import RemarkTemplate from '../models/RemarkTemplate.js';
import { templatePatterns } from './automatedMessages.js';

/**
 * templatePatterns() of every remark template, read again at most every 5
 * minutes: every reply-state lookup needs them, and templates change rarely.
 * All templates, switched off ones too: messages sent with them are still
 * stored. Never throws: without the templates, no message is taken for one.
 */

const CACHE_MS = 5 * 60 * 1000;
let cached = null;
let cachedAt = 0;
let loading = null;

export async function getTemplatePatterns() {
  if (cached && Date.now() - cachedAt < CACHE_MS) return cached;
  if (loading) return loading;
  loading = RemarkTemplate.find({}).select('name text').lean()
    .then((templates) => {
      cached = templatePatterns(templates);
      cachedAt = Date.now();
      return cached;
    })
    .catch((error) => {
      console.warn(`[Remark templates] Could not read them: ${error.message}`);
      return cached || { status: null, any: null };
    })
    .finally(() => { loading = null; });
  return loading;
}
