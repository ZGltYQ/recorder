import Store from 'electron-store';
import { DatabaseManager } from './database';
import { OpenRouterClient, Message } from './openrouter';

export interface ConversationMessage {
  id: string;
  speaker: string;
  text: string;
  timestamp: number;
  isQuestion?: boolean;
}

export interface AISuggestion {
  id: string;
  question: string;
  response: string;
  timestamp: number;
}

export class ConversationManager {
  private messages: ConversationMessage[] = [];
  private currentSessionId: string | null = null;
  private openRouterClient: OpenRouterClient;
  private maxMessages: number = 50;
  private currentLanguage: string = 'en';

  // Multilingual question word patterns
  private questionWordsMap: Record<string, string[]> = {
    en: ['what', 'when', 'where', 'who', 'why', 'how', 'can', 'could', 'would', 'should', 'is', 'are', 'do', 'does', 'did', 'will', 'shall', 'may', 'might'],
    ru: ['что', 'когда', 'где', 'кто', 'почему', 'зачем', 'как', 'куда', 'откуда', 'какой', 'какая', 'какое', 'какие', 'каком', 'какого', 'какому', 'каких', 'чей', 'чья', 'чьё', 'чьи', 'может', 'можешь', 'можете', 'будет', 'будешь', 'будете', 'умеет', 'умеешь', 'умеют', 'ли'],
    uk: ['що', 'коли', 'де', 'хто', 'чому', 'навіщо', 'як', 'куди', 'звідки', 'який', 'яка', 'яке', 'які', 'якому', 'якого', 'яких', 'чий', 'чия', 'чиє', 'чиї', 'може', 'можеш', 'можете', 'буде', 'будеш', 'будете', 'вміє', 'вмієш', 'вміють', 'чи'],
    es: ['qué', 'cuál', 'cuáles', 'cuándo', 'dónde', 'quién', 'quiénes', 'por qué', 'cómo', 'puede', 'puedes', 'podría', 'podrías', 'es', 'son', 'será', 'serás'],
    fr: ['quoi', 'que', 'quel', 'quelle', 'quels', 'quelles', 'quand', 'où', 'qui', 'pourquoi', 'comment', 'combien', 'peut', 'peux', 'pourrait', 'pourrais', 'est', 'sont', 'sera'],
    de: ['was', 'wann', 'wo', 'wer', 'warum', 'wie', 'welche', 'welcher', 'welches', 'kann', 'kannst', 'könnte', 'könntest', 'ist', 'sind', 'wird', 'werden'],
    it: ['cosa', 'che', 'quale', 'quali', 'quando', 'dove', 'chi', 'perché', 'come', 'può', 'puoi', 'potrebbe', 'potresti', 'è', 'sono', 'sarà'],
    pt: ['que', 'qual', 'quais', 'quando', 'onde', 'quem', 'por que', 'como', 'pode', 'podes', 'poderia', 'poderias', 'é', 'são', 'será'],
    pl: ['co', 'kiedy', 'gdzie', 'kto', 'dlaczego', 'jak', 'jaki', 'jaka', 'jakie', 'może', 'możesz', 'mógł', 'mogła', 'jest', 'są', 'będzie'],
    zh: ['什么', '什麼', '为什么', '為什麼', '怎么', '怎麼', '哪里', '哪裡', '谁', '誰', '何时', '何時', '多少', '如何', '吗', '嗎'],
    ja: ['何', 'なに', 'なん', 'いつ', 'どこ', '誰', 'だれ', 'なぜ', 'どう', 'どのように', 'どれ', 'いくつ', 'です', 'ます', 'か'],
    ko: ['무엇', '뭐', '언제', '어디', '누구', '왜', '어떻게', '몇', '어느', '입니까', '습니까', '까'],
    ar: ['ما', 'ماذا', 'متى', 'أين', 'من', 'لماذا', 'كيف', 'كم', 'أي', 'هل', 'أ'],
  };

  constructor(
    private store: Store,
    private dbManager: DatabaseManager
  ) {
    const apiKey = this.store.get('openrouter.apiKey', '') as string;
    const model = this.store.get('openrouter.model', 'anthropic/claude-3.5-sonnet') as string;
    this.currentLanguage = this.store.get('stt.language', 'en') as string;
    this.openRouterClient = new OpenRouterClient(apiKey);
    this.openRouterClient.updateModel(model);

    console.log(`🌍 ConversationManager initialized with language: ${this.currentLanguage}`);
  }

  /**
   * Add a new message to the conversation
   */
  async addMessage(speaker: string, text: string, messageId?: string): Promise<ConversationMessage> {
    // Make message ID globally unique by prepending session ID
    // Python sends IDs like "msg_1", "msg_2" which collide across sessions
    let uniqueId: string;
    if (messageId && this.currentSessionId) {
      // Create session-scoped ID: "sessionId:msg_1"
      uniqueId = `${this.currentSessionId}:${messageId}`;
    } else {
      uniqueId = messageId || this.generateId();
    }

    const message: ConversationMessage = {
      id: uniqueId,
      speaker,
      text,
      timestamp: Date.now(),
      isQuestion: this.detectQuestion(text),
    };

    console.log(`📨 Adding message: id=${message.id}, speaker=${speaker || '(empty)'}, sessionId=${this.currentSessionId}`);

    this.messages.push(message);

    // Save to database if we have an active session
    if (this.currentSessionId) {
      try {
        await this.dbManager.addMessage(this.currentSessionId, message);
        console.log(`💾 Message ${message.id} saved to database in session ${this.currentSessionId}`);
      } catch (error: any) {
        console.error(`❌ Failed to save message ${message.id} to database:`, error.message);
        // Don't throw - allow the message to still be processed even if DB save fails
      }
    } else {
      console.warn(`⚠️ Message ${message.id} NOT saved to database - no active session!`);
    }

    // Trim old messages to keep memory manageable
    if (this.messages.length > this.maxMessages) {
      this.messages = this.messages.slice(-this.maxMessages);
    }

    return message;
  }

  /**
   * Detect if text is a question (multilingual)
   */
  private detectQuestion(text: string): boolean {
    const lowerText = text.toLowerCase().trim();

    // Universal: Check for question marks in multiple languages
    // ? (Latin), ؟ (Arabic), ？ (CJK fullwidth)
    if (lowerText.endsWith('?') || lowerText.endsWith('؟') || lowerText.endsWith('？')) {
      console.log(`❓ Question detected by punctuation: "${text.substring(0, 50)}..."`);
      return true;
    }

    // If language is 'auto', check all language patterns
    const languagesToCheck = this.currentLanguage === 'auto'
      ? ['en', 'ru', 'uk', 'es', 'fr', 'de', 'it', 'pt', 'pl', 'zh', 'ja', 'ko', 'ar']
      : [this.currentLanguage];

    for (const lang of languagesToCheck) {
      const questionWords = this.questionWordsMap[lang];
      if (!questionWords) continue;

      // For CJK languages (Chinese, Japanese, Korean), check if question word appears anywhere
      const isCJK = ['zh', 'ja', 'ko'].includes(lang);
      // For Russian/Ukrainian, also check anywhere for question particles like "ли" / "чи"
      const isFlexible = ['ru', 'uk'].includes(lang);

      if (isCJK || isFlexible) {
        const hasQuestionWord = questionWords.some(word => {
          // For question particles (ли, чи), check if they appear anywhere
          if (['ли', 'чи'].includes(word)) {
            return lowerText.includes(' ' + word + ' ') || lowerText.endsWith(' ' + word);
          }
          // For other words, check in first 3 words for Slavic languages
          if (isFlexible) {
            const words = lowerText.split(/\s+/).slice(0, 3);
            return words.includes(word);
          }
          // For CJK, check anywhere
          return lowerText.includes(word);
        });

        if (hasQuestionWord) {
          console.log(`❓ Question detected by keyword in "${lang}": "${text.substring(0, 50)}..."`);
          return true;
        }
      } else {
        // For other languages, check if text starts with question word
        const startsWithQuestionWord = questionWords.some(word => {
          // Check exact start match with space after
          if (lowerText.startsWith(word + ' ')) {
            return true;
          }
          // Also check if the entire text is just the question word
          if (lowerText === word) {
            return true;
          }
          return false;
        });

        if (startsWithQuestionWord) {
          console.log(`❓ Question detected by keyword in "${lang}": "${text.substring(0, 50)}..."`);
          return true;
        }
      }
    }

    return false;
  }

  /**
   * Generate response for detected question
   */
  async generateResponse(questionText: string): Promise<string> {
    const contextMessages = this.getContextMessages();

    const messages: Message[] = [
      {
        role: 'system',
        content: 'You are an AI assistant helping to generate responses for a conversation. Based on the conversation context and the question, provide a helpful, concise response.',
      },
      ...contextMessages.map(msg => ({
        role: 'user' as const,
        content: `${msg.speaker}: ${msg.text}`,
      })),
      {
        role: 'user',
        content: `Generate a response to this question: "${questionText}"`,
      },
    ];

    const response = await this.openRouterClient.chat(messages);
    return response;
  }

  /**
   * Summarize the conversation
   */
  async summarizeConversation(): Promise<string> {
    const contextMessages = this.getContextMessages();

    if (contextMessages.length === 0) {
      return 'No conversation to summarize.';
    }

    const conversationText = contextMessages
      .map(msg => `${msg.speaker}: ${msg.text}`)
      .join('\n');

    const messages: Message[] = [
      {
        role: 'system',
        content: 'You are an AI assistant that summarizes conversations. Provide a concise summary highlighting key points, decisions, and action items.',
      },
      {
        role: 'user',
        content: `Summarize this conversation:\n\n${conversationText}`,
      },
    ];

    const summary = await this.openRouterClient.chat(messages);
    return summary;
  }

  /**
   * Get recent messages for context
   */
  private getContextMessages(): ConversationMessage[] {
    // Return last 20 messages for context
    return this.messages.slice(-20);
  }

  /**
   * Start a new conversation session
   */
  async startNewSession(title?: string): Promise<string> {
    this.messages = [];
    this.currentSessionId = this.generateId();

    const sessionTitle = title || `Conversation ${new Date().toLocaleString()}`;
    await this.dbManager.createSession(this.currentSessionId, sessionTitle);

    return this.currentSessionId;
  }

  /**
   * Load an existing session
   */
  async loadSession(sessionId: string): Promise<void> {
    this.currentSessionId = sessionId;
    this.messages = await this.dbManager.getSessionMessages(sessionId);
  }

  /**
   * Get current messages
   */
  getMessages(): ConversationMessage[] {
    return this.messages;
  }

  /**
   * Get current session ID
   */
  getCurrentSessionId(): string | null {
    return this.currentSessionId;
  }

  /**
   * Update OpenRouter API key
   */
  updateApiKey(apiKey: string): void {
    this.store.set('openrouter.apiKey', apiKey);
    this.openRouterClient = new OpenRouterClient(apiKey);
  }

  /**
   * Update model selection
   */
  updateModel(model: string): void {
    this.store.set('openrouter.model', model);
    this.openRouterClient.setModel(model);
  }

  /**
   * Update language for question detection
   */
  updateLanguage(language: string): void {
    this.currentLanguage = language;
    console.log(`🌍 Question detection language updated to: ${language}`);
  }

  /**
   * Update speaker for a message by ID
   */
  async updateMessageSpeaker(messageId: string, speaker: string): Promise<void> {
    console.log(`🔍 ConversationManager.updateMessageSpeaker called: messageId=${messageId}, speaker=${speaker}`);

    // Convert Python message ID to session-scoped ID
    const sessionScopedId = this.currentSessionId ? `${this.currentSessionId}:${messageId}` : messageId;
    console.log(`🔑 Converted messageId "${messageId}" to session-scoped ID "${sessionScopedId}"`);

    // Update in memory
    const messageIndex = this.messages.findIndex(msg => msg.id === sessionScopedId);
    console.log(`📋 In-memory messages count: ${this.messages.length}, found at index: ${messageIndex}`);

    if (messageIndex !== -1) {
      this.messages[messageIndex].speaker = speaker;
      console.log(`✏️ Updated in-memory speaker for message ${messageId}`);
    } else {
      console.warn(`⚠️ Message ${messageId} not found in memory!`);
    }

    // Update in database if we have an active session
    if (this.currentSessionId) {
      console.log(`💾 Updating database for session ${this.currentSessionId}`);
      try {
        await this.dbManager.updateMessageSpeaker(sessionScopedId, speaker);
        console.log(`💾 Database update completed for message ${sessionScopedId}`);
      } catch (error: any) {
        console.error(`❌ Failed to update speaker in database for message ${sessionScopedId}:`, error.message);
        // Don't throw - allow the in-memory update to proceed even if DB update fails
      }
    } else {
      console.warn(`⚠️ No active session! Cannot update database for message ${messageId}`);
    }
  }

  /**
   * Generate unique ID
   */
  private generateId(): string {
    return `${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
  }

  /**
   * Clear current conversation
   */
  async clearConversation(): Promise<void> {
    // Delete current session from database if it exists
    if (this.currentSessionId) {
      try {
        await this.dbManager.deleteSession(this.currentSessionId);
        console.log(`🗑️ Deleted session ${this.currentSessionId} from database`);
      } catch (error: any) {
        console.error(`❌ Failed to delete session ${this.currentSessionId} from database:`, error.message);
        // Continue anyway to clear in-memory state
      }
      this.currentSessionId = null;
    }

    // Clear in-memory messages
    this.messages = [];
  }

  /**
   * Export a session
   */
  async exportSession(sessionId: string): Promise<any> {
    return await this.dbManager.exportSession(sessionId);
  }
}
