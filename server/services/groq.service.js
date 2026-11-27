const axios = require('axios');

const DEFAULT_MODELS = [
  'openai/gpt-oss-120b',
  'qwen/qwen3.8-27b',
  'openai/gpt-oss-20b',
];

class GroqService {
  constructor() {
    this.apiKey = process.env.GROQ_API_KEY;
    this.apiUrl = 'https://api.groq.com/openai/v1/chat/completions';
    this.models = [
      ...(process.env.GROQ_MODEL ? [process.env.GROQ_MODEL.trim()] : []),
      ...DEFAULT_MODELS,
    ].filter((model, index, list) => model && list.indexOf(model) === index);
  }

  ensureApiKey() {
    if (!this.apiKey) {
      throw new Error('GROQ_API_KEY not configured');
    }
  }

  parseJsonContent(content) {
    const withoutThink = content.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
    const cleaned = withoutThink.replace(/```json/gi, '').replace(/```/g, '').trim();
    try {
      return JSON.parse(cleaned);
    } catch {
      const start = cleaned.indexOf('{');
      const end = cleaned.lastIndexOf('}');
      if (start !== -1 && end > start) {
        return JSON.parse(cleaned.slice(start, end + 1));
      }
      throw new Error('Groq API returned invalid JSON');
    }
  }

  async chatCompletion(prompt, temperature = 0.7, maxTokens = 4096) {
    this.ensureApiKey();

    let lastError = null;
    for (const model of this.models) {
      try {
        const response = await axios.post(
          this.apiUrl,
          {
            model,
            messages: [{ role: 'user', content: prompt }],
            temperature,
            max_tokens: maxTokens,
            response_format: { type: 'json_object' },
          },
          {
            headers: {
              Authorization: `Bearer ${this.apiKey}`,
              'Content-Type': 'application/json',
            },
            timeout: 30000,
          }
        );

        if (response.status < 200 || response.status >= 300) {
          throw new Error(`Groq API error: ${response.status}`);
        }

        const choices = response.data?.choices;
        if (!choices || choices.length === 0) {
          throw new Error('Groq API returned no choices');
        }

        const content = choices[0]?.message?.content;
        if (!content) {
          throw new Error('Groq API returned no content');
        }

        return this.parseJsonContent(content);
      } catch (error) {
        lastError = error;
        const apiMessage = error.response?.data?.error?.message || error.message;
        console.error(`Groq API failed (${model}):`, apiMessage);

        if (error.response?.status === 401) {
          throw new Error('Groq API authentication failed. Check GROQ_API_KEY.');
        }
      }
    }

    if (lastError?.response?.status === 429) {
      throw new Error('Rate limit exceeded. Please try again after some time.');
    }
    const detail = lastError?.response?.data?.error?.message || lastError?.message || 'Unknown error';
    throw new Error(`Groq generation failed: ${detail}`);
  }

  generateResume(userDescription) {
    const prompt = `You are a professional resume writer. Create a detailed resume from the following user description.
Return ONLY valid JSON. No markdown. No explanation.

{
  "meta": "Resume generated",
  "data": {
    "personalInformation": {
      "fullName": "Name",
      "email": "email@example.com",
      "phoneNumber": "Phone",
      "location": "City, Country",
      "linkedIn": null,
      "gitHub": null,
      "portfolio": null
    },
    "summary": "Professional summary",
    "skills": [{"title": "Skill", "level": "Beginner/Intermediate/Expert"}],
    "experience": [],
    "education": [],
    "projects": [],
    "certifications": [],
    "languages": [],
    "interests": [],
    "achievements": []
  }
}

User Description: ${userDescription}`;

    return this.chatCompletion(prompt, 0.7, 4096);
  }

  generateInterviewQuestions(skills) {
    const safeSkills = Array.isArray(skills) ? skills.filter((s) => typeof s === 'string' && s.trim()) : [];
    const skillsText = safeSkills.length ? safeSkills.join(', ') : 'general software engineering';

    const prompt = `You are an expert technical interview coach.
Generate interview questions and strong sample answers tailored to these skills: ${skillsText}.

Return ONLY valid JSON in this exact shape:
{
  "meta": "Interview prep generated",
  "questions": [
    {
      "question": "...",
      "answer": "...",
      "category": "technical|behavioral|problem-solving"
    }
  ]
}

Requirements:
- Return 10 questions.
- Balance technical and behavioral questions.
- Keep answers practical, concise, and interview-ready.
- No markdown. No extra text.`;

    return this.chatCompletion(prompt, 0.6, 4096);
  }
}

module.exports = new GroqService();
