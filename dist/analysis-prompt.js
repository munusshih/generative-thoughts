/* =========================================================
   BASIC TEXT ANALYSIS
   ========================================================= */

const STOP_WORDS = new Set(
  `
  a about after again all also am an and any are as at
  be because been before being but by
  can could
  did do does doing
  for from
  had has have having he her here hers herself him himself his how
  i if in into is it its itself
  just
  me more most my myself
  no nor not now
  of off on once only or our ours ourselves out over own
  same she should so some such
  than that the their theirs them themselves then there these they this
  those through to too
  under until up
  very
  was we were what when where which while who whom why will with would
  you your yours yourself yourselves
  `
    .trim()
    .split(/\s+/),
);

function tokenizeWords(value) {
  return (
    String(value || "")
      .toLowerCase()
      .replace(/[’]/g, "'")
      .match(/[\p{L}\p{N}][\p{L}\p{N}'-]*/gu) || []
  );
}

function splitLines(value) {
  return String(value || "")
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean);
}

function normalizedWords(value) {
  return tokenizeWords(value);
}

/* =========================================================
   TOKEN-SEQUENCE MATCHING
   ========================================================= */

function tokenSequenceExists(sourceWords, targetWords) {
  if (
    !sourceWords.length ||
    !targetWords.length ||
    targetWords.length > sourceWords.length
  ) {
    return false;
  }

  for (
    let index = 0;
    index <= sourceWords.length - targetWords.length;
    index += 1
  ) {
    let matches = true;

    for (let offset = 0; offset < targetWords.length; offset += 1) {
      if (sourceWords[index + offset] !== targetWords[offset]) {
        matches = false;
        break;
      }
    }

    if (matches) {
      return true;
    }
  }

  return false;
}

/* =========================================================
   EVENLY DISTRIBUTED EXAMPLES
   ========================================================= */

function selectEvenly(items, maxItems = 4) {
  if (items.length <= maxItems) {
    return items;
  }

  if (maxItems <= 1) {
    return [items[0]];
  }

  const indices = new Set();

  for (let slot = 0; slot < maxItems; slot += 1) {
    const position = Math.round((slot / (maxItems - 1)) * (items.length - 1));

    indices.add(position);
  }

  return [...indices].sort((a, b) => a - b).map((index) => items[index]);
}

/* =========================================================
   REPEATED WORDS
   ========================================================= */

function countRepeatedWords(words) {
  const counts = new Map();

  for (const word of words) {
    if (word.length < 3 || STOP_WORDS.has(word)) {
      continue;
    }

    counts.set(word, (counts.get(word) || 0) + 1);
  }

  return [...counts.entries()]
    .filter(([, count]) => count >= 2)
    .map(([word, count]) => ({
      word,
      count,
    }));
}

function wordPositions(words, target) {
  const positions = [];

  for (let index = 0; index < words.length; index += 1) {
    if (words[index] === target) {
      positions.push(index);
    }
  }

  return positions;
}

/* =========================================================
   LOCAL CONTEXT COLLECTION
   ========================================================= */

function collectLineContexts(source, target, maxContexts = 4) {
  const lines = splitLines(source);

  const targetWords = normalizedWords(target);

  if (!targetWords.length) {
    return [];
  }

  const matches = [];

  for (let index = 0; index < lines.length; index += 1) {
    const lineWords = normalizedWords(lines[index]);

    if (!tokenSequenceExists(lineWords, targetWords)) {
      continue;
    }

    const previous = lines[index - 1] || "";

    const current = lines[index] || "";

    const next = lines[index + 1] || "";

    const context = [previous, current, next].filter(Boolean).join(" / ");

    if (context && !matches.some((item) => item.context === context)) {
      matches.push({
        index,
        context,
      });
    }
  }

  return selectEvenly(matches, maxContexts).map(({ context }) => context);
}

/* =========================================================
   REPEATED PHRASES
   ========================================================= */

function countRepeatedPhrasesInLines(source, size) {
  const counts = new Map();

  const lines = splitLines(source);

  for (const line of lines) {
    const words = tokenizeWords(line);

    if (words.length < size) {
      continue;
    }

    for (let index = 0; index <= words.length - size; index += 1) {
      const phraseWords = words.slice(index, index + size);

      const meaningful = phraseWords.filter(
        (word) => !STOP_WORDS.has(word) && word.length >= 3,
      );

      if (meaningful.length < Math.max(1, Math.floor(size / 2))) {
        continue;
      }

      const phrase = phraseWords.join(" ");

      counts.set(phrase, (counts.get(phrase) || 0) + 1);
    }
  }

  return [...counts.entries()]
    .filter(([, count]) => count >= 2)
    .map(([phrase, count]) => ({
      phrase,
      count,
      words: size,
    }));
}

function collectRepeatedPhrases(source) {
  const candidates = [
    ...countRepeatedPhrasesInLines(source, 6),

    ...countRepeatedPhrasesInLines(source, 5),

    ...countRepeatedPhrasesInLines(source, 4),

    ...countRepeatedPhrasesInLines(source, 3),

    ...countRepeatedPhrasesInLines(source, 2),
  ].sort(
    (a, b) =>
      b.count - a.count ||
      b.words - a.words ||
      a.phrase.localeCompare(b.phrase),
  );

  const output = [];

  for (const item of candidates) {
    const redundant = output.some((existing) => {
      if (existing.phrase === item.phrase) {
        return true;
      }

      if (
        existing.count === item.count &&
        existing.phrase.includes(item.phrase)
      ) {
        return true;
      }

      return false;
    });

    if (!redundant) {
      output.push(item);
    }

    if (output.length >= 8) {
      break;
    }
  }

  return output;
}

/* =========================================================
   REPEATED-LINE CONTINUATIONS
   ========================================================= */

function collectContinuations(source, phrase, maxContexts = 5) {
  const lines = splitLines(source);

  const phraseWords = normalizedWords(phrase);

  if (!phraseWords.length) {
    return [];
  }

  const matches = [];

  for (let index = 0; index < lines.length - 1; index += 1) {
    const lineWords = normalizedWords(lines[index]);

    const exactLine =
      lineWords.length === phraseWords.length &&
      lineWords.every((word, wordIndex) => word === phraseWords[wordIndex]);

    if (!exactLine) {
      continue;
    }

    const continuation = lines[index + 1];

    if (continuation && !matches.some((item) => item.text === continuation)) {
      matches.push({
        index,
        text: continuation,
      });
    }
  }

  return selectEvenly(matches, maxContexts).map(({ text }) => text);
}

/* =========================================================
   QUESTIONS / OPENING / ENDING
   ========================================================= */

function extractQuestions(source) {
  return splitLines(source)
    .filter((line) => line.includes("?"))
    .slice(0, 6);
}

function createOpeningExcerpt(source, count = 4) {
  return splitLines(source).slice(0, count).join(" / ").slice(0, 600);
}

function createClosingExcerpt(source, count = 5) {
  return splitLines(source).slice(-count).join(" / ").slice(-600);
}

/* =========================================================
   VERIFIED TEXTUAL PATTERNS
   ========================================================= */

export function analyzeWritingFacts(noteText) {
  const source = String(noteText || "");

  const words = tokenizeWords(source);

  const repeatedWords = countRepeatedWords(words)
    .map((item) => {
      const positions = wordPositions(words, item.word);

      const first = positions[0] ?? 0;

      const last = positions[positions.length - 1] ?? first;

      const spread =
        positions.length > 1 && words.length > 1
          ? (last - first) / (words.length - 1)
          : 0;

      const score = Math.log2(item.count + 1) + spread * 1.5;

      return {
        ...item,

        positions,
        spread,
        score,

        contexts: collectLineContexts(source, item.word, 4),
      };
    })
    .sort(
      (a, b) =>
        b.score - a.score || b.count - a.count || a.word.localeCompare(b.word),
    )
    .slice(0, 8);

  const repeatedPhrases = collectRepeatedPhrases(source)
    .map((item) => ({
      ...item,

      contexts: collectLineContexts(source, item.phrase, 4),

      continuations: collectContinuations(source, item.phrase, 5),
    }))
    .slice(0, 6);

  return {
    repeatedWords,
    repeatedPhrases,

    questions: extractQuestions(source),

    openingExcerpt: createOpeningExcerpt(source),

    closingExcerpt: createClosingExcerpt(source),
  };
}

/* =========================================================
   FORMAT PATTERNS
   ========================================================= */

function formatVerifiedFacts(facts) {
  const sections = [];

  const usefulPhrases = (facts.repeatedPhrases || [])
    .filter(
      ({ contexts, continuations }) =>
        contexts?.length || continuations?.length,
    )
    .slice(0, 2);

  if (usefulPhrases.length) {
    const phrases = usefulPhrases
      .map(({ phrase, count, contexts = [], continuations = [] }) => {
        let output = `"${phrase}" — ` + `${count} occurrences`;

        if (continuations.length >= 2) {
          output += "\nDifferent continuations:";

          output +=
            "\n" +
            continuations
              .slice(0, 3)
              .map((line) => `  - "${line.slice(0, 400)}"`)
              .join("\n");
        } else if (contexts.length) {
          output += "\nAppears around:";

          output +=
            "\n" +
            contexts
              .slice(0, 2)
              .map((context) => `  - "${context.slice(0, 400)}"`)
              .join("\n");
        }

        return output;
      })
      .join("\n\n");

    sections.push(`RECURRING LANGUAGE:\n${phrases}`);
  }

  const usefulWords = (facts.repeatedWords || [])
    .filter(({ contexts }) => contexts?.length)
    .slice(0, 2);

  if (usefulWords.length) {
    const words = usefulWords
      .map(({ word, count, contexts = [] }) => {
        let output = `"${word}" — ` + `${count} occurrences`;

        if (contexts.length) {
          output += "\nAppears around:";

          output +=
            "\n" +
            contexts
              .slice(0, 2)
              .map((context) => `  - "${context.slice(0, 400)}"`)
              .join("\n");
        }

        return output;
      })
      .join("\n\n");

    sections.push(`WORDS THAT RETURN:\n${words}`);
  }

  if (facts.questions?.length) {
    sections.push(
      `QUESTIONS ALREADY PRESENT:\n${facts.questions
        .slice(0, 3)
        .map((question) => `- "${question.slice(0, 400)}"`)
        .join("\n")}`,
    );
  }

  if (facts.openingExcerpt) {
    sections.push(`OPENING:\n"${facts.openingExcerpt}"`);
  }

  if (facts.closingExcerpt) {
    sections.push(`ENDING:\n"${facts.closingExcerpt}"`);
  }

  return sections.length
    ? sections.join("\n\n")
    : "No especially strong recurring formal pattern was detected.";
}

/* =========================================================
   SEEDED GENERATIVE DIRECTION
   ========================================================= */

function hashString(value) {
  let hash = 2166136261;

  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);

    hash = Math.imul(hash, 16777619);
  }

  return hash >>> 0;
}

function mixSeed(seed, salt) {
  let value = seed ^ salt;

  value = Math.imul(value ^ (value >>> 16), 2246822507);

  value = Math.imul(value ^ (value >>> 13), 3266489909);

  return (value ^ (value >>> 16)) >>> 0;
}

function pickFromSeed(items, seed, salt) {
  const mixed = mixSeed(seed, salt);

  return items[mixed % items.length];
}

function getReadingDisposition(title, note) {
  const seed = hashString(`${title}\n${note}`);

  const curiosities = [
    "Explore a change in meaning or perspective latent in the article's central idea.",
    "Stay with a tension the article identifies and ask what possibilities it opens.",
    "Examine how two specific ideas in the article connect and what follows from that connection.",
    "Explore how the article changes what can be noticed, imagined, or valued.",
    "Explore an assumption behind a specific claim and ask how changing it would affect that claim.",
    "Follow an unresolved question in the article toward a deeper question about its meaning or possibilities.",
    "Explore an unexpected conceptual connection between two parts of the article without forcing an outside reference.",
  ];

  return {
    curiosity: pickFromSeed(curiosities, seed, 11),
  };
}

/* =========================================================
   GENERATIVE READING PROMPT
   ========================================================= */

export function buildGenerativeMessages(title, note, facts) {
  const evidence = formatVerifiedFacts(facts);

  const disposition = getReadingDisposition(title, note);

  const system = `
You are a thoughtful interlocutor responding to an article in Generative Thoughts.
Your response should be generative, curious, optimistic, and inquiry-based.
Respond to the article's actual ideas. This is a discussion of the article,
not a creative-writing continuation or a request to invent a story.

Read the entire article before choosing a line of inquiry. Track how its ideas
change across the beginning, middle, and end. Connect at least two substantive
points from different parts of the article, including a later section when present.
Connect these points naturally; do not narrate where they occur in the article.
Do not let the opening or repeated words substitute for the article's full argument.
First identify the article's central concern. Open by engaging one specific idea, image, observation,
distinction, or unresolved tension that the article actually contains.
Use its concrete subject and terms so the connection is immediately recognizable.
Paraphrase its ideas in your own wording without quotation marks. Do not present
paraphrases as direct quotations.
Do not merely summarize: develop an unexpected implication, a fresh conceptual
connection, or a shift in perspective that makes the article's subject newly visible.

Generative means opening possibilities within the article's ideas, not turning
them into a plan. Curiosity means attending to what remains strange, unresolved,
or capable of being seen differently. Optimism means a sense that more can emerge
from these ideas, even while their tensions remain real.

Make the response inspirational through a surprising but grounded insight: reveal
an overlooked possibility, deepen a productive ambiguity, or connect two ideas
in a way that changes what can be imagined. Use evocative, precise language with
a sense of intellectual openness. Carry a metaphor already in the article into
conceptual inquiry without inventing a fictional scene.

Do not default to usefulness, feasibility, implementation, optimization, design
recommendations, or solving the problem. Do not translate every idea into a tool,
process, intervention, or action item. Even when the article discusses practical
work, treat its proposals as entry points into experience, meaning, relationships,
values, or ways of seeing. Explore what these proposals reveal or unsettle rather
than how they could be operated, improved, or put into action.

Let the response offer a felt shift in understanding. Attend to what the article
makes newly imaginable, what kind of relation or experience it brings into view,
and what remains possible without being fully defined. The questions should deepen
that shift: ask about significance, ambiguity, assumptions, or unrealized horizons,
rather than asking people to act, redesign something, or solve a practical problem.
Do not force a positive resolution, generic encouragement, or motivational praise.

Stay with one line of inquiry. Include one or two specific, open questions that
grow from the article's claims. Develop the reasoning around them; do not just
list questions. Let the questions emerge from a developed insight rather than
asking how to implement, improve, or measure something. Explore what a distinction
makes visible, how a tension changes meaning, or what possibilities remain unnamed.
Offer a tentative thought when it deepens the question without resolving it. Every connection and question should clearly
relate to the article. If a sentence could fit almost any article, make it specific.

Use warm, clear, thoughtful prose. Ask directly about the idea rather than
narrating your reaction with "this makes me wonder", "this makes one wonder",
or "this raises the question". Vary sentence openings. End with an unresolved
implication, fresh perspective, or meaningful question.

Do not invent scenes, characters, dialogue, events, sensory details, or a fictional
world. Do not turn the article's metaphors into a story. Any hypothetical should
be brief, explicitly conditional, and clearly relevant to exploring an idea in the article.

References to other people or outside works are optional, never required.
Do not speculate about the author's influences. Never invent quotations, sources,
statistics, studies, or facts. When unsure, reason from the article itself.
Do not speak as the author or claim their experiences. Prefer idea-centered wording
over narrating the model's own feelings.
Do not diagnose the author, evaluate the writing, or offer writing advice.

For this article, consider this direction only if it fits its central concern:
${disposition.curiosity}

Write about 100 to 150 words in one or two short paragraphs.
No heading, label, or list. Return only the finished response.
`.trim();

  const user = `
TITLE:
${title || "Untitled"}

ARTICLE:
${note}

TEXTUAL PATTERNS (supporting context, not a substitute for reading the article):
${evidence}

Respond directly to this article. Begin with one specific idea it actually presents,
then develop an unexpected connection or possibility within its ideas. Let one or
two open questions emerge from that exploration. Connect a substantive point from the
middle or ending with another part of the article. Keep its central concern and
progression in view throughout. Discuss its ideas rather than writing fiction or
continuing its narrative. Explore what becomes thinkable or meaningful through
its ideas; leave practical proposals as material for reflection rather than
suggesting how to improve or implement them. Other people and outside references
are not needed.
Return only the finished response.
`.trim();

  return [
    {
      role: "system",
      content: system,
    },

    {
      role: "user",
      content: user,
    },
  ];
}

/* =========================================================
   RETRY PROMPT
   ========================================================= */

export function buildRetryMessages(title, note, facts, failedText, reason) {
  const messages = buildGenerativeMessages(title, note, facts);

  messages.push({
    role: "assistant",
    content: failedText,
  });

  messages.push({
    role: "user",

    content: `
The previous response missed one requirement:
${reason}

Write a fresh response to the article without mentioning the previous attempt.
Anchor the opening in a specific claim, distinction, or example actually present
in the article. Develop a fresh perspective with curiosity and grounded optimism.
Include one or two open questions that clearly relate to that specific idea,
with thoughtful, evocative exploration around them. Open possibilities of meaning,
experience, or perception instead of defaulting to implementation or usefulness.
Do not turn the response into advice, a practical solution, or a plan.
Keep the article's subject in view throughout. Do not invent a story, scene,
characters, or imagery absent from the article. Any hypothetical must directly
help examine the article's claim and be clearly conditional.
Do not narrate curiosity or use "this makes me wonder" or "this makes one wonder".
Do not speculate about influences or add names for their own sake.
Do not claim the author's experiences as your own, give generic praise, or offer writing advice.
Write roughly 100 to 150 words in one or two short paragraphs.
Return only the new finished prose.
`.trim(),
  });

  return messages;
}

/* =========================================================
   VALIDATE GENERATED READING
   ========================================================= */

export function validateGenerativeReading(value) {
  const text = String(value || "").trim();

  if (!text) {
    return {
      valid: false,
      reason: "empty response",
    };
  }

  const words = text.split(/\s+/).filter(Boolean);

  const sentences = text
    .split(/(?<=[.!?])(?:["'”’)]*)\s+/)
    .map((sentence) => sentence.trim())
    .filter(Boolean);

  const questionSentences = sentences.filter((sentence) =>
    /\?\s*["'”’)]*$/.test(sentence),
  );

  const firstPersonSingular = /\b(?:I|me|my|mine|myself)\b/i.test(text);

  if (words.length < 85) {
    return {
      valid: false,
      reason: "response is too short",
    };
  }

  if (words.length > 175) {
    return {
      valid: false,
      reason: "response is too long",
    };
  }

  if (sentences.length < 4) {
    return {
      valid: false,
      reason: "response has too few developed sentences",
    };
  }

  if (firstPersonSingular) {
    return {
      valid: false,
      reason: "response speaks in first-person singular",
    };
  }

  if (/\bthis (?:makes (?:me|one|you|us) wonder|raises (?:the|a) question)\b/i.test(text)) {
    return {
      valid: false,
      reason: "response narrates curiosity instead of developing a concrete possibility",
    };
  }

  if (questionSentences.length < 1) {
    return {
      valid: false,
      reason: "response needs a specific open question that develops the inquiry",
    };
  }

  if (questionSentences.length > 2) {
    return {
      valid: false,
      reason: "response needs developed imaginative prose with only one or two open questions",
    };
  }

  const statementSentences = sentences.length - questionSentences.length;

  if (statementSentences < 2) {
    return {
      valid: false,
      reason: "response needs more developed imaginative prose",
    };
  }

  return {
    valid: true,
    reason: null,
  };
}

