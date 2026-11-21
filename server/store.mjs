import {DatabaseSync} from 'node:sqlite';
import {mkdirSync} from 'node:fs';
import {dirname} from 'node:path';
export function createStore(path){
 if(path!==':memory:')mkdirSync(dirname(path),{recursive:true,mode:0o700});
 const db=new DatabaseSync(path);db.exec('PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS orders(id TEXT PRIMARY KEY, token TEXT NOT NULL, body TEXT NOT NULL); CREATE TABLE IF NOT EXISTS attempts(id TEXT PRIMARY KEY, order_id TEXT NOT NULL, receipt TEXT UNIQUE, body TEXT NOT NULL);');
 return {db,saveOrder(order){db.prepare('INSERT INTO orders VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET body=excluded.body').run(order.id,order.tokenHash,JSON.stringify(order))},order(id){const row=db.prepare('SELECT body FROM orders WHERE id=?').get(id);return row?JSON.parse(row.body):null},orders(){return db.prepare('SELECT body FROM orders').all().map(row=>JSON.parse(row.body))},saveAttempt(attempt){db.prepare('INSERT INTO attempts VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET receipt=excluded.receipt,body=excluded.body').run(attempt.id,attempt.orderID,attempt.receipt||null,JSON.stringify(attempt))},attempts(orderID){return db.prepare('SELECT body FROM attempts WHERE order_id=?').all(orderID).map(row=>JSON.parse(row.body))},callback(token){return db.prepare('SELECT body FROM attempts').all().map(row=>JSON.parse(row.body)).find(a=>a.callbackToken===token)},transaction(fn){db.exec('BEGIN IMMEDIATE');try{const result=fn();db.exec('COMMIT');return result}catch(error){db.exec('ROLLBACK');throw error}},close(){db.close()}};
}
