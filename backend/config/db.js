const dns = require('dns');
const mongoose = require('mongoose');
const dotenv = require('dotenv');

// Load environment variables from backend/.env
dotenv.config();

const MONGODB_URI = process.env.MONGODB_URI || process.env.DATABASE_URL;

if (!MONGODB_URI) {
  throw new Error('Missing required environment variable: MONGODB_URI');
}

// Some environments can have restricted DNS resolution which causes
// `querySrv ECONNREFUSED` errors when using MongoDB Atlas SRV URIs.
//
// You can override this by setting MONGODB_DNS_SERVERS (comma-separated).
const dnsServers = process.env.MONGODB_DNS_SERVERS
  ? process.env.MONGODB_DNS_SERVERS.split(',').map((s) => s.trim()).filter(Boolean)
  : ['8.8.8.8', '1.1.1.1'];

dns.setServers(dnsServers);

/**
 * Connect to MongoDB via Mongoose.
 *
 * Logs:
 *   - "MongoDB connected successfully"
 *   - "MongoDB connection failed"
 */
async function connectDB() {
  try {
    await mongoose.connect(MONGODB_URI);
    console.log('MongoDB connected successfully');
  } catch (error) {
    console.error('MongoDB connection failed', error);
    throw error;
  }
}

module.exports = {
  connectDB,
  mongoose,
};
