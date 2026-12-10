/**
 * Turns an Axios error into a string that is safe to render.
 *
 * The backend's Zod middleware (src/utils/validate.js) answers a failed request
 * with `{ error: 'Validation failed', details: [{ field, message }] }`. Reading
 * `details` straight into state and rendering it puts an array of objects into
 * JSX, which throws React error #31 ("Objects are not valid as a React child")
 * and takes the whole page down through the error boundary — hiding the very
 * message that explains what the user got wrong.
 *
 * Flattening `details` here keeps the per-field text, which is the useful part:
 * the caller gets "email: Invalid email format" rather than "Validation failed".
 *
 * @param {unknown} err       - the caught error (Axios or otherwise)
 * @param {string} [fallback] - message to use when the response carries none
 * @returns {string} always a string, never an object or array
 */
export function errorMessage(err, fallback) {
  const data = err?.response?.data;
  const details = data?.details;

  if (Array.isArray(details) && details.length > 0) {
    const text = details
      .map((detail) => {
        if (typeof detail === 'string') return detail;
        if (!detail || typeof detail !== 'object') return '';
        return detail.field ? `${detail.field}: ${detail.message}` : (detail.message || '');
      })
      .filter(Boolean)
      .join('; ');
    if (text) return text;
  }

  if (typeof details === 'string' && details.trim()) return details;

  // `fallback` outranks err.message so callers keep their own friendly copy
  // instead of surfacing Axios internals like "Request failed with status code 500".
  return data?.error || fallback || err?.message || 'Something went wrong. Please try again.';
}

export default errorMessage;
