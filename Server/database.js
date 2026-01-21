// ============================================
// DATABASE SETUP FILE
// ============================================
// This file creates and manages the SQLite database
// Think of this as the filing cabinet organizer

const sqlite3 = require('sqlite3').verbose();
const path = require('path');

// ============================================
// CREATE DATABASE FILE
// ============================================
// This creates the ledger.db file in the data folder
// __dirname means "the current folder where this file is"
// .. means "go up one folder"
// So we go up from 'server' folder to 'CafeNotebook' folder, then into 'data' folder

const dbPath = path.join(__dirname, '..', 'data', 'ledger.db');
const db = new sqlite3.Database(dbPath, (err) => {
  if (err) {
    console.error('❌ Error opening database:', err.message);
  } else {
    console.log('✅ Connected to SQLite database at:', dbPath);
  }
});

// ============================================
// CREATE TABLES
// ============================================
// This function creates all 4 tables if they don't exist yet
// "IF NOT EXISTS" means: only create if not already there

function initializeDatabase() {
  // TABLE 1: DAYS
  // Stores each day's information
  db.run(`
    CREATE TABLE IF NOT EXISTS days (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      date TEXT UNIQUE NOT NULL,
      day_name TEXT NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `, (err) => {
    if (err) {
      console.error('❌ Error creating days table:', err.message);
    } else {
      console.log('✅ Days table ready');
    }
  });

  // TABLE 2: CUSTOMERS
  // Stores customer information for each day
  db.run(`
    CREATE TABLE IF NOT EXISTS customers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      day_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      status TEXT DEFAULT 'unpaid',
      payment_method TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (day_id) REFERENCES days(id)
    )
  `, (err) => {
    if (err) {
      console.error('❌ Error creating customers table:', err.message);
    } else {
      console.log('✅ Customers table ready');
    }
  });

  // TABLE 3: ENTRIES
  // Stores each amount added to a customer
  db.run(`
    CREATE TABLE IF NOT EXISTS entries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      customer_id INTEGER NOT NULL,
      amount REAL NOT NULL,
      timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (customer_id) REFERENCES customers(id)
    )
  `, (err) => {
    if (err) {
      console.error('❌ Error creating entries table:', err.message);
    } else {
      console.log('✅ Entries table ready');
    }
  });

  // TABLE 4: PAYMENTS
  // Stores payment records when customer pays
  db.run(`
    CREATE TABLE IF NOT EXISTS payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      customer_id INTEGER NOT NULL,
      amount REAL NOT NULL,
      method TEXT NOT NULL,
      settled_date TEXT, -- YYYY-MM-DD (Local Time)
      timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (customer_id) REFERENCES customers(id)
    )
  `, (err) => {
    if (err) {
      console.error('❌ Error creating payments table:', err.message);
    } else {
      console.log('✅ Payments table ready');
      // MIGRATION: Check if settled_date column exists, add if not
      db.all("PRAGMA table_info(payments)", (err, columns) => {
        if (err) return;
        const hasDateCol = columns.some(c => c.name === 'settled_date');
        if (!hasDateCol) {
          console.log('⚠️ Migrating database: Adding settled_date column...');
          db.run("ALTER TABLE payments ADD COLUMN settled_date TEXT", (err) => {
             if (!err) {
                 console.log('✅ Migration complete: settled_date added. Backfilling...');
                 // Backfill existing records
                 db.all("SELECT id, timestamp FROM payments", (err, rows) => {
                     if (err || !rows) return;
                     const stmt = db.prepare("UPDATE payments SET settled_date = ? WHERE id = ?");
                     rows.forEach(row => {
                         // Convert UTC timestamp to local YYYY-MM-DD
                         // Assuming server local time is desired reference
                         const date = new Date(row.timestamp);
                         const y = date.getFullYear();
                         const m = String(date.getMonth() + 1).padStart(2, '0');
                         const d = String(date.getDate()).padStart(2, '0');
                         const localDate = `${y}-${m}-${d}`;
                         stmt.run(localDate, row.id);
                     });
                     stmt.finalize();
                     console.log('✅ Backfill complete.');
                 });
             }
          });
        }
      });
    }
  });
}

// ============================================
// RUN THE INITIALIZATION
// ============================================
// This actually creates the tables when this file is loaded

initializeDatabase();

// ============================================
// EXPORT THE DATABASE
// ============================================
// This makes the 'db' variable available to other files
// So server.js can use it to read/write data

module.exports = db;
