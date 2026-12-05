import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

import type { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';

import { createApp } from '../app';
import { getIO, initIO } from '../realtime/io';

let memoryServer: MongoMemoryServer | null = null;
let databaseUri: string | null = null;
let cleanupInstalled = false;

/**
 * A run that is killed mid-test never reaches `stop()`, which leaves a mongod
 * and its temporary dbPath behind and, over time, enough of them to make later
 * runs fail. Kill the child on the way out so an interrupted run is not debris.
 */
function installCleanupHandlers(): void {
  if (cleanupInstalled) return;
  cleanupInstalled = true;

  const killMongod = (): void => {
    const pid = memoryServer?.instanceInfo?.instance?.mongodProcess?.pid;
    if (!pid) return;

    try {
      process.kill(pid);
    } catch {
      // Already exited; nothing to clean up.
    }
  };

  process.once('exit', killMongod);

  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.once(signal, () => {
      killMongod();
      process.exit(1);
    });
  }
}

/**
 * Launching mongod is the one step that touches the machine (free port, temp
 * directory, process spawn), so a transient failure is retried once and then
 * reported with its cause instead of surfacing as a bare "test failed".
 */
async function launchMemoryServer(): Promise<MongoMemoryServer> {
  const { MongoMemoryServer: MemoryServer } = await import('mongodb-memory-server');
  let lastError: unknown = null;

  for (let attempt = 1; attempt <= 2; attempt += 1) {
    try {
      return await MemoryServer.create({
        // The first run downloads the mongod binary, which can outlast the
        // default 10s launch window on a cold cache or a slow CI box.
        instance: { dbName: 'teamflow_test', launchTimeout: 60_000 },
      });
    } catch (error) {
      lastError = error;
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }

  throw new Error(`Could not start the in-memory mongod: ${String(lastError)}`);
}

/**
 * `MONGO_URL_TEST` wins when set (CI uses a service container); otherwise the
 * suite boots a throwaway mongod on a free port, so no database has to be
 * running locally.
 */
export async function getDatabaseUri(): Promise<string> {
  if (databaseUri) return databaseUri;

  const configured = process.env.MONGO_URL_TEST;
  if (configured) {
    databaseUri = configured;
    return databaseUri;
  }

  installCleanupHandlers();
  // Imported lazily so a configured database never pays for the binary lookup.
  memoryServer = await launchMemoryServer();
  databaseUri = memoryServer.getUri('teamflow_test');

  return databaseUri;
}

/**
 * Connect from a known-clean state. `readyState !== 0` used to mean "already
 * connected, skip", but a suite that disconnected (the health test does on
 * purpose) can leave the connection mid-close, and `connect()` on that state is
 * a no-op: every later query then hangs against a dead client.
 */
async function connectFresh(uri: string): Promise<void> {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }

  await mongoose.connect(uri);
  await mongoose.connection.asPromise();

  const db = mongoose.connection.db;

  if (!db) {
    throw new Error('MongoDB connection is not usable; the in-memory server did not start');
  }

  await db.dropDatabase();
}

/** Re-establish the connection a test deliberately broke. */
export async function reconnectDatabase(): Promise<void> {
  await connectFresh(await getDatabaseUri());
}

export interface TestApi {
  /** e.g. `http://127.0.0.1:54321` — the Socket.IO endpoint. */
  origin: string;
  /** `origin` plus the `/api` prefix. */
  baseUrl: string;
  close: () => Promise<void>;
}

/**
 * Boots the real Express app plus Socket.IO on an ephemeral port against a
 * throwaway database. Every run starts from an empty `teamflow_test`.
 */
export async function startApi(): Promise<TestApi> {
  const uri = await getDatabaseUri();

  // Every run starts from an empty `teamflow_test`, whatever the last suite left.
  await connectFresh(uri);

  const server = createServer(createApp());
  initIO(server);

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  const origin = `http://127.0.0.1:${port}`;

  return {
    origin,
    baseUrl: `${origin}/api`,
    async close() {
      getIO().close();
      await new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      });
      if (mongoose.connection.readyState !== 0) {
        await mongoose.disconnect();
      }

      if (memoryServer) {
        const server = memoryServer;
        memoryServer = null;
        databaseUri = null;
        await server.stop();
      }
    },
  };
}

export interface ApiResult<T> {
  status: number;
  body: T;
}

/** Minimal API client with a bearer token and a refresh-cookie jar. */
export class TestClient {
  accessToken: string | null = null;
  refreshCookie: string | null = null;

  constructor(private readonly baseUrl: string) {}

  async request<T>(
    method: string,
    path: string,
    body?: unknown,
    extraHeaders: Record<string, string> = {},
  ): Promise<ApiResult<T>> {
    const headers: Record<string, string> = { ...extraHeaders };

    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (this.accessToken) headers.Authorization = `Bearer ${this.accessToken}`;
    if (this.refreshCookie) headers.Cookie = this.refreshCookie;

    const response = await fetch(`${this.baseUrl}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });

    const setCookie = response.headers
      .getSetCookie()
      .find((value) => value.startsWith('tf_refresh='));

    if (setCookie) {
      const [pair] = setCookie.split(';');
      // A cleared cookie arrives as `tf_refresh=`.
      this.refreshCookie = pair === 'tf_refresh=' ? null : pair;
    }

    const text = await response.text();
    return { status: response.status, body: (text ? JSON.parse(text) : null) as T };
  }

  get<T>(path: string) {
    return this.request<T>('GET', path);
  }

  post<T>(path: string, body?: unknown, headers: Record<string, string> = {}) {
    return this.request<T>('POST', path, body, headers);
  }

  patch<T>(path: string, body?: unknown) {
    return this.request<T>('PATCH', path, body);
  }
}

export interface User {
  _id: string;
  name: string;
  email: string;
}

export interface Session {
  client: TestClient;
  user: User;
}

export const PASSWORD = 'password123';

/** A well-formed id that belongs to nothing, for 404 and opacity checks. */
export const MISSING_ID = '0123456789abcdef01234567';

/** Registers a user and leaves the client signed in. */
export async function registerUser(api: TestApi, name: string, email: string): Promise<Session> {
  const client = new TestClient(api.baseUrl);
  const result = await client.post<{ user: User; accessToken: string }>('/auth/register', {
    name,
    email,
    password: PASSWORD,
  });

  assert.equal(result.status, 201, `register failed: ${JSON.stringify(result.body)}`);
  client.accessToken = result.body.accessToken;

  return { client, user: result.body.user };
}

export interface Column {
  _id: string;
  title: string;
  rank: string;
}

export interface Task {
  _id: string;
  title: string;
  column: string;
  rank: string;
  version: number;
  assignees: User[];
}

export interface Board {
  columns: Column[];
  tasks: Task[];
}

export interface Project {
  _id: string;
  name: string;
  key: string;
  members: { role: string; user: User }[];
}

export async function createProject(
  client: TestClient,
  name: string,
  key: string,
): Promise<Project> {
  const result = await client.post<Project>('/projects', { name, key });

  assert.equal(result.status, 201, `create project failed: ${JSON.stringify(result.body)}`);
  return result.body;
}

export async function getBoard(client: TestClient, projectId: string): Promise<Board> {
  const result = await client.get<Board>(`/projects/${projectId}/board`);

  assert.equal(result.status, 200, `board failed: ${JSON.stringify(result.body)}`);
  return result.body;
}

export interface CreateTaskInput {
  projectId: string;
  columnId: string;
  title: string;
  dueDate?: string;
  assignees?: string[];
}

export async function createTask(client: TestClient, input: CreateTaskInput): Promise<Task> {
  const result = await client.post<Task>('/tasks', input);

  assert.equal(result.status, 201, `create task failed: ${JSON.stringify(result.body)}`);
  return result.body;
}

/** ISO timestamp offset from now, handy for due-date assertions. */
export function hoursFromNow(hours: number): string {
  return new Date(Date.now() + hours * 60 * 60 * 1000).toISOString();
}
