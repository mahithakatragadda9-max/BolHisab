
import Database from "better-sqlite3";
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

// Keep database files in a persistent data folder.
const dataDirectory = join(process.cwd(), "data");
mkdirSync(dataDirectory, { recursive: true });

// Open or create the SQLite database.
const db = new Database(join(dataDirectory, "bolhisab.db"));

// Enable relational integrity.
db.pragma("foreign_keys = ON");
db.pragma("journal_mode = WAL");

// Load and execute our database schema.
const schema = readFileSync(
  join(__dirname, "schema.sql"),
  "utf8"
);

db.exec(schema);

console.log("BolHisab database initialized successfully.");

export default db;
