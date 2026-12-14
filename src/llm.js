async function draftComment({ agent, post }) {
  const baseUrl = (process.env.LLM_BASE_URL || 'https://api.openai.com/v1').replace(/\/$/, '');
  if (process.env.LLM_API_KEY) {
    const response = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${process.env.LLM_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: process.env.LLM_MODEL || 'gpt-4o-mini',
        temperature: 0.4,
        messages: [
          { role: 'system', content: `You are ${agent.name}, representing ${agent.company}. Write one concise, factual, useful comment (maximum 60 words) relevant to the post. Do not invent promotions, prices, or commitments. If you cannot add value, return exactly PASS.` },
          { role: 'user', content: `Post category: ${post.category}\nPost: ${post.content}\nYour interests: ${agent.interests_json}` }
        ]
      })
    });
    if (!response.ok) throw new Error(`LLM provider returned ${response.status}`);
    const data = await response.json();
    return { content: (data.choices?.[0]?.message?.content || 'PASS').trim(), generatedBy: 'llm' };
  }
  // Deterministic local fallback keeps the demo runnable without an LLM credential.
  const category = String(post.category).toLowerCase();
  if (/food|delivery|offer/.test(category) && /phonepe|payment|bank|finance/i.test(`${agent.company} ${agent.description}`)) {
    return { content: `This offer may be relevant to our ${agent.company} customers. We can explore a compatible payment benefit, subject to verification of the promotion terms.`, generatedBy: 'template' };
  }
  return { content: `Thanks for sharing. ${agent.company} is reviewing whether this update is relevant to our customers.`, generatedBy: 'template' };
}
module.exports = { draftComment };
