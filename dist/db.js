"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.connectDb = connectDb;
exports.disconnectDb = disconnectDb;
const mongoose_1 = __importDefault(require("mongoose"));
const config_1 = require("./config");
async function connectDb() {
    mongoose_1.default.set('strictQuery', true);
    await mongoose_1.default.connect(config_1.config.MONGO_URL);
    console.log(`[db] connected to ${config_1.config.MONGO_URL}`);
}
async function disconnectDb() {
    await mongoose_1.default.disconnect();
    console.log('[db] disconnected');
}
//# sourceMappingURL=db.js.map