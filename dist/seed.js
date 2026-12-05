"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const db_1 = require("./db");
const Activity_1 = require("./models/Activity");
const Column_1 = require("./models/Column");
const Comment_1 = require("./models/Comment");
const Notification_1 = require("./models/Notification");
const Organization_1 = require("./models/Organization");
const Project_1 = require("./models/Project");
const Task_1 = require("./models/Task");
const User_1 = require("./models/User");
const rank_1 = require("./services/rank");
const PASSWORD = 'password123';
const ORG_NAME = 'TeamFlow Demo';
const SEED_USERS = [
    { email: 'ada@teamflow.dev', name: 'Ada Lovelace' },
    { email: 'grace@teamflow.dev', name: 'Grace Hopper' },
    { email: 'linus@teamflow.dev', name: 'Linus Torvalds' },
];
const DAY_MS = 24 * 60 * 60 * 1000;
function inDays(days) {
    return new Date(Date.now() + days * DAY_MS);
}
async function findOrCreateUser(email, name) {
    const existing = await User_1.User.findOne({ email });
    if (existing)
        return existing;
    // The model hashes passwordHash in a pre-save hook.
    return User_1.User.create({ email, passwordHash: PASSWORD, name });
}
async function seed() {
    await (0, db_1.connectDb)();
    const users = [];
    for (const seedUser of SEED_USERS) {
        users.push(await findOrCreateUser(seedUser.email, seedUser.name));
    }
    const [ada, grace, linus] = users;
    if (!ada || !grace || !linus)
        throw new Error('Seed users missing');
    const organization = await Organization_1.Organization.findOne({ name: ORG_NAME });
    const org = organization ??
        (await Organization_1.Organization.create({
            name: ORG_NAME,
            owner: ada._id,
            members: users.map((user) => user._id),
        }));
    // Rebuild only the demo org's projects so re-running the seed is idempotent.
    const oldProjects = await Project_1.Project.find({ orgId: org._id }).select('_id').lean();
    const oldIds = oldProjects.map((project) => project._id);
    if (oldIds.length > 0) {
        const oldTasks = await Task_1.Task.find({ project: { $in: oldIds } })
            .select('_id')
            .lean();
        await Comment_1.Comment.deleteMany({ task: { $in: oldTasks.map((task) => task._id) } });
        await Notification_1.Notification.deleteMany({ 'payload.projectId': { $in: oldIds } });
        await Activity_1.Activity.deleteMany({ project: { $in: oldIds } });
        await Task_1.Task.deleteMany({ project: { $in: oldIds } });
        await Column_1.Column.deleteMany({ project: { $in: oldIds } });
        await Project_1.Project.deleteMany({ _id: { $in: oldIds } });
    }
    const project = await Project_1.Project.create({
        orgId: org._id,
        name: 'Website Redesign',
        key: 'WEB',
        color: '#6366f1',
        createdBy: ada._id,
        members: [
            { user: ada._id, role: 'owner' },
            { user: grace._id, role: 'member' },
            { user: linus._id, role: 'member' },
        ],
    });
    const todoRank = (0, rank_1.rankBetween)(null, null);
    const doingRank = (0, rank_1.rankBetween)(todoRank, null);
    const doneRank = (0, rank_1.rankBetween)(doingRank, null);
    const columns = await Column_1.Column.insertMany([
        { project: project._id, title: 'To Do', rank: todoRank },
        { project: project._id, title: 'In Progress', rank: doingRank },
        { project: project._id, title: 'Done', rank: doneRank },
    ]);
    const [todo, doing, done] = columns;
    if (!todo || !doing || !done)
        throw new Error('Columns missing');
    const seedTasks = [
        {
            column: todo._id,
            title: 'Audit the current landing page',
            description: 'List the sections that need rewrites and the analytics gaps.',
            assignees: [ada._id],
            priority: 'high',
            dueDate: inDays(-1),
            labels: ['research'],
        },
        {
            column: todo._id,
            title: 'Draft the new information architecture',
            description: '',
            assignees: [grace._id],
            priority: 'medium',
            dueDate: inDays(2),
            labels: ['content'],
        },
        {
            column: todo._id,
            title: 'Collect customer quotes',
            description: 'Three short quotes per industry.',
            assignees: [linus._id, grace._id],
            priority: 'low',
            dueDate: inDays(6),
            labels: ['content', 'marketing'],
        },
        {
            column: doing._id,
            title: 'Build the pricing comparison table',
            description: 'Responsive table with the three plan tiers.',
            assignees: [grace._id],
            priority: 'urgent',
            dueDate: inDays(1),
            labels: ['engineering'],
        },
        {
            column: doing._id,
            title: 'Design the hero illustration',
            description: '',
            assignees: [linus._id],
            priority: 'medium',
            dueDate: inDays(4),
            labels: ['design'],
        },
        {
            column: doing._id,
            title: 'Write the release announcement',
            description: 'Needs legal review before publishing.',
            assignees: [ada._id],
            priority: 'high',
            dueDate: inDays(3),
            labels: ['marketing'],
        },
        {
            column: done._id,
            title: 'Set up the staging environment',
            description: '',
            assignees: [linus._id],
            priority: 'medium',
            dueDate: inDays(-4),
            labels: ['engineering'],
        },
        {
            column: done._id,
            title: 'Pick the type scale',
            description: '',
            assignees: [grace._id],
            priority: 'low',
            dueDate: inDays(-2),
            labels: ['design'],
        },
    ];
    let lastRank = null;
    for (const seedTask of seedTasks) {
        lastRank = (0, rank_1.rankBetween)(lastRank, null);
        await Task_1.Task.create({
            ...seedTask,
            project: project._id,
            rank: lastRank,
            createdBy: ada._id,
            version: 1,
        });
    }
    console.log('[seed] done');
    console.log(`[seed] organization: ${org.name}`);
    console.log(`[seed] project: ${project.name} (${project.key})`);
    console.log(`[seed] tasks: ${seedTasks.length}, columns: ${columns.length}`);
    console.log('[seed] accounts (password "password123"):');
    for (const seedUser of SEED_USERS)
        console.log(`  - ${seedUser.email}`);
    await (0, db_1.disconnectDb)();
}
void seed().catch((error) => {
    console.error('[seed] failed', error);
    process.exitCode = 1;
});
//# sourceMappingURL=seed.js.map