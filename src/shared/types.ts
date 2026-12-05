/**
 * Shared domain types. These describe the JSON shape the API returns, so all
 * dates are ISO-8601 strings and ids are Mongo ObjectId hex strings.
 */

export type ID = string;

export type Priority = 'low' | 'medium' | 'high' | 'urgent';
export const PRIORITIES: readonly Priority[] = ['low', 'medium', 'high', 'urgent'];

export type ProjectRole = 'owner' | 'admin' | 'member';
export const PROJECT_ROLES: readonly ProjectRole[] = ['owner', 'admin', 'member'];

export type NotificationType = 'assigned' | 'mention' | 'due_soon' | 'comment';

export type ActivityVerb =
  'created' | 'updated' | 'moved' | 'deleted' | 'commented' | 'member_added' | 'password_reset';

export interface User {
  _id: ID;
  email: string;
  name: string;
  avatarUrl?: string | null;
  createdAt: string;
}

export interface Organization {
  _id: ID;
  name: string;
  owner: ID;
  members: ID[];
}

export interface ProjectMember {
  user: User;
  role: ProjectRole;
}

export interface Project {
  _id: ID;
  orgId: ID;
  name: string;
  key: string;
  color: string;
  members: ProjectMember[];
  createdBy: ID;
  createdAt: string;
}

export interface Column {
  _id: ID;
  project: ID;
  title: string;
  rank: string;
  wipLimit?: number | null;
  createdAt: string;
}

export interface Task {
  _id: ID;
  project: ID;
  column: ID;
  title: string;
  description: string;
  assignees: User[];
  priority: Priority;
  dueDate?: string | null;
  labels: string[];
  rank: string;
  createdBy: ID;
  version: number;
  createdAt: string;
  updatedAt: string;
}

/** Returned once, when an owner issues a password reset for a member. */
export interface PasswordResetGrant {
  token: string;
  expiresAt: string;
  user: User;
}

export interface Comment {
  _id: ID;
  task: ID;
  author: User;
  body: string;
  mentions: User[];
  createdAt: string;
}

export interface NotificationPayload {
  taskId?: ID;
  projectId?: ID;
  commentId?: ID;
  text?: string;
}

export interface Notification {
  _id: ID;
  user: ID;
  type: NotificationType;
  payload: NotificationPayload;
  read: boolean;
  createdAt: string;
}

export interface ActivityTarget {
  type: 'task' | 'comment' | 'project' | 'member';
  id: ID;
}

export interface Activity {
  _id: ID;
  project: ID;
  actor: User;
  verb: ActivityVerb;
  target: ActivityTarget;
  meta: Record<string, unknown>;
  createdAt: string;
}

/* -------------------------------------------------------------------------- */
/* Composite API responses                                                     */
/* -------------------------------------------------------------------------- */

export interface BoardData {
  columns: Column[];
  tasks: Task[];
}

export interface AuthResponse {
  user: User;
  accessToken: string;
}

export interface ColumnCount {
  columnId: ID;
  title: string;
  count: number;
}

export interface AssigneeStats {
  userId: ID;
  name: string;
  open: number;
  overdue: number;
}

export interface DayCount {
  date: string;
  count: number;
}

export interface ProjectAnalytics {
  perColumn: ColumnCount[];
  overdue: number;
  upcoming: number;
  perAssignee: AssigneeStats[];
  completedLast30d: DayCount[];
}

/* -------------------------------------------------------------------------- */
/* Socket payloads                                                             */
/* -------------------------------------------------------------------------- */

export interface TaskTrend {
  columnId: ID;
  rank: string;
}

export interface TaskMovedPayload {
  task: Task;
  prev: TaskTrend;
  originSocketId?: string;
}

export interface PresencePayload {
  projectId: ID;
  online: ID[];
}

/**
 * The project's member list after a membership change. `removedUserId` names
 * the member who lost access, so their open tab can leave before its socket is
 * taken out of the room.
 */
export interface ProjectMembersPayload {
  project: Project;
  removedUserId?: ID;
}

export interface TypingPayload {
  taskId: ID;
  userId: ID;
  typing: boolean;
}
