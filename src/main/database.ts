import Database from 'better-sqlite3';
import { ConversationMessage } from './conversation-manager';

export interface ConversationSession {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
}

export class DatabaseManager {
  private db: Database.Database;

  constructor(private dbPath: string) {
    this.db = new Database(dbPath);
  }

  /**
   * Initialize database schema
   */
  async initialize(): Promise<void> {
    // Create sessions table
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS sessions (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      )
    `);

    // Create messages table
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS messages (
        id TEXT PRIMARY KEY,
        session_id TEXT NOT NULL,
        speaker TEXT NOT NULL,
        text TEXT NOT NULL,
        timestamp INTEGER NOT NULL,
        is_question INTEGER DEFAULT 0,
        FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE CASCADE
      )
    `);

    // Create index for faster queries
    this.db.exec(`
      CREATE INDEX IF NOT EXISTS idx_messages_session_id ON messages(session_id);
      CREATE INDEX IF NOT EXISTS idx_messages_timestamp ON messages(timestamp);
      CREATE INDEX IF NOT EXISTS idx_sessions_created_at ON sessions(created_at);
    `);
  }

  /**
   * Create a new conversation session
   */
  async createSession(id: string, title: string): Promise<void> {
    const now = Date.now();
    const stmt = this.db.prepare(`
      INSERT INTO sessions (id, title, created_at, updated_at)
      VALUES (?, ?, ?, ?)
    `);

    stmt.run(id, title, now, now);
  }

  /**
   * Get all conversation sessions
   */
  async getSessions(): Promise<ConversationSession[]> {
    const stmt = this.db.prepare(`
      SELECT id, title, created_at as createdAt, updated_at as updatedAt
      FROM sessions
      ORDER BY updated_at DESC
    `);

    return stmt.all() as ConversationSession[];
  }

  /**
   * Get a specific session
   */
  async getSession(id: string): Promise<ConversationSession | null> {
    const stmt = this.db.prepare(`
      SELECT id, title, created_at as createdAt, updated_at as updatedAt
      FROM sessions
      WHERE id = ?
    `);

    return (stmt.get(id) as ConversationSession) || null;
  }

  /**
   * Add a message to a session
   */
  async addMessage(sessionId: string, message: ConversationMessage): Promise<void> {
    const stmt = this.db.prepare(`
      INSERT INTO messages (id, session_id, speaker, text, timestamp, is_question)
      VALUES (?, ?, ?, ?, ?, ?)
    `);

    stmt.run(
      message.id,
      sessionId,
      message.speaker,
      message.text,
      message.timestamp,
      message.isQuestion ? 1 : 0
    );

    // Update session's updated_at timestamp
    const updateStmt = this.db.prepare(`
      UPDATE sessions SET updated_at = ? WHERE id = ?
    `);

    updateStmt.run(Date.now(), sessionId);
  }

  /**
   * Get all messages for a session
   */
  async getSessionMessages(sessionId: string): Promise<ConversationMessage[]> {
    const stmt = this.db.prepare(`
      SELECT id, speaker, text, timestamp, is_question as isQuestion
      FROM messages
      WHERE session_id = ?
      ORDER BY timestamp ASC
    `);

    const rows = stmt.all(sessionId) as any[];

    return rows.map(row => ({
      id: row.id,
      speaker: row.speaker,
      text: row.text,
      timestamp: row.timestamp,
      isQuestion: row.isQuestion === 1,
    }));
  }

  /**
   * Delete a session and all its messages
   */
  async deleteSession(sessionId: string): Promise<void> {
    const stmt = this.db.prepare('DELETE FROM sessions WHERE id = ?');
    stmt.run(sessionId);
  }

  /**
   * Search messages by text
   */
  async searchMessages(query: string): Promise<Array<ConversationMessage & { sessionId: string }>> {
    const stmt = this.db.prepare(`
      SELECT
        m.id,
        m.session_id as sessionId,
        m.speaker,
        m.text,
        m.timestamp,
        m.is_question as isQuestion
      FROM messages m
      WHERE m.text LIKE ?
      ORDER BY m.timestamp DESC
      LIMIT 100
    `);

    const rows = stmt.all(`%${query}%`) as any[];

    return rows.map(row => ({
      id: row.id,
      sessionId: row.sessionId,
      speaker: row.speaker,
      text: row.text,
      timestamp: row.timestamp,
      isQuestion: row.isQuestion === 1,
    }));
  }

  /**
   * Update speaker for a message by ID
   */
  async updateMessageSpeaker(messageId: string, speaker: string): Promise<void> {
    const stmt = this.db.prepare(`
      UPDATE messages SET speaker = ? WHERE id = ?
    `);

    stmt.run(speaker, messageId);
  }

  /**
   * Export session as JSON
   */
  async exportSession(sessionId: string): Promise<{ session: ConversationSession; messages: ConversationMessage[] }> {
    const session = await this.getSession(sessionId);
    const messages = await this.getSessionMessages(sessionId);

    if (!session) {
      throw new Error('Session not found');
    }

    return { session, messages };
  }

  /**
   * Close database connection
   */
  close(): void {
    this.db.close();
  }
}
