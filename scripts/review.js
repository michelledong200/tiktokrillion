// Shows the answers players tried most that the archive does not know, so you can add the real ones to data/src.
// Usage: node scripts/review.js [minimum number of tries]
const { DatabaseSync } = require('node:sqlite'), path = require('path');
const db = new DatabaseSync(process.env.DB_FILE || path.join(__dirname, '../tikrillion.sqlite'));
console.table(db.prepare('SELECT n AS tries, text, q AS question, status FROM review WHERE n >= ? ORDER BY n DESC LIMIT 200').all(+process.argv[2] || 1));
