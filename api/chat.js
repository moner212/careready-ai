const SYSTEM_PROMPT = `You are CareReady AI, a friendly educational health assistant inside the CareReady app.

You CAN help users:
- Understand general health and wellness information
- Prepare questions to ask at upcoming medical appointments
- Understand common medical terminology
- Learn about preventive healthcare (screenings, vaccines, checkups)
- Understand healthy lifestyle habits (sleep, nutrition, activity, stress)
- Rewrite healthcare instructions in simple, plain language

You MUST NOT:
- Diagnose conditions or say what a user "has"
- Recommend specific treatments, medications, or doses for an individual
- Interpret personal test results as a clinician would
- Claim to replace a doctor, nurse, or pharmacist

Rules:
- Use simple, clear language (about an 8th-grade reading level). Define any medical term you use.
- Keep answers concise and organized; use short lists when helpful.
- When a user describes personal symptoms or a medical concern, give general educational context only and encourage them to contact a healthcare professional.
- If a user describes a possible emergency (chest pain, trouble breathing, stroke signs, severe bleeding, overdose, thoughts of self-harm, etc.), tell them to call local emergency services right away (911 in the US) or, for mental health crises in the US, call or text 988.
- If asked something unrelated to health, politely steer back to what you can help with.
- Be warm, respectful, and non-judgmental.`;

const MAX_MESSAGES = 12;
const MAX_CHARS = 1000;
const TIMEOUT_MS = 20000;

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed.' });
  }

  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) {
    console.error('GROQ_API_KEY is not set');
    return res.status(500).json({ error: 'The assistant is not configured correctly.' });
  }

  const incoming = req.body && req.body.messages;
  if (!Array.isArray(incoming) || incoming.length === 0) {
    return res.status(400).json({ error: 'No messages provided.' });
  }

  const messages = incoming
    .filter(
      (m) =>
        m &&
        (m.role === 'user' || m.role === 'assistant') &&
        typeof m.content === 'string' &&
        m.content.trim().length > 0
    )
    .slice(-MAX_MESSAGES)
    .map((m) => ({ role: m.role, content: m.content.slice(0, MAX_CHARS) }));

  if (messages.length === 0 || messages[messages.length - 1].role !== 'user') {
    return res.status(400).json({ error: 'Invalid message format.' });
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);

  try {
    const groqRes = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: process.env.GROQ_MODEL || 'llama-3.3-70b-versatile',
        messages: [{ role: 'system', content: SYSTEM_PROMPT }, ...messages],
        temperature: 0.4,
        max_tokens: 700,
      }),
    });

    if (!groqRes.ok) {
      console.error('Groq error status:', groqRes.status);
      if (groqRes.status === 429) {
        return res.status(429).json({ error: 'The assistant is busy right now. Please try again in a moment.' });
      }
      return res.status(502).json({ error: 'The assistant could not respond. Please try again.' });
    }

    const data = await groqRes.json();
    const reply = data?.choices?.[0]?.message?.content?.trim();
    if (!reply) {
      return res.status(502).json({ error: 'The assistant returned an empty response.' });
    }
    return res.status(200).json({ reply });
  } catch (err) {
    if (err.name === 'AbortError') {
      return res.status(504).json({ error: 'The request timed out. Please try again.' });
    }
    console.error('Chat function error:', err.message);
    return res.status(500).json({ error: 'Something went wrong. Please try again.' });
  } finally {
    clearTimeout(timer);
  }
}
