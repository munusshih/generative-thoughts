import test from "node:test";
import assert from "node:assert/strict";
import { generateLlamaAnalysis, splitArticle, validateArticleResponse, prepareArticleResponse } from "../server/llama-analysis.mjs";

const answer = "The article's distinction between access and maintenance makes the later discussion of repair especially useful. Opening a workshop provides access, but keeping its tools usable requires a different kind of commitment. Treating repair as part of the shared practice could make participation more durable, while leaving room for people to contribute in different ways. How might a workshop make maintenance visible without turning it into a barrier to entry? The proposed shared repair log offers one place to investigate that tension. It could reveal whether responsibility grows through repeated participation or whether a clearer arrangement is needed to sustain the project over time.";

function streamedReply(content, overrides = {}) {
  const { done = true, done_reason = "stop" } = overrides;
  const events = [
    { choices: [{ delta: { reasoning_content: "private reasoning" } }] },
    { choices: [{ delta: { content: content.slice(0, 71) } }] },
    { choices: [{ delta: { content: content.slice(71) }, finish_reason: done ? done_reason : null }] },
    { choices: [], usage: { prompt_tokens: 700, completion_tokens: 160 } },
  ];
  const bytes = new TextEncoder().encode(events.map((event) => `data: ${JSON.stringify(event)}\r\n\r\n`).join("") + "data: [DONE]\r\n\r\n");
  return new Response(new ReadableStream({ start(controller) {
    controller.enqueue(bytes.slice(0, 37));
    controller.enqueue(bytes.slice(37));
    controller.close();
  } }));
}

test("full-article synthesis sends the source to Llama", async () => {
  const text = "Workshops need access.\n" + "A shared tool can support learning.\n".repeat(30) + "The final proposal is a shared repair log.";
  const progress = [];
  const result = await generateLlamaAnalysis({ title: "Shared workshops", text,
    onProgress: (event) => progress.push(event),
    fetchImpl: async (url, options) => {
      assert.equal(url, "http://127.0.0.1:9931/v1/chat/completions");
      const body = JSON.parse(options.body);
      assert.equal(body.model, "ggml-org/gpt-oss-20b-GGUF:MXFP4");
      assert.equal(body.max_tokens, 2048);
      assert.equal(body.reasoning_effort, "low");
      assert.ok(body.messages[1].content.includes(text));
      return streamedReply(answer);
    },
  });
  assert.equal(result.trace.inputCharacters, text.length);
  assert.equal(result.trace.inputTruncated, false);
  assert.equal(result.trace.source, "llama");
  assert.equal(result.trace.inputTokens, 700);
  assert.equal(result.trace.outputTokens, 160);
  assert.equal(result.modelProvenance.runtime, "Llama");
  assert.equal(result.trace.readingMode, "full-article");
  assert.equal(result.trace.valid, true);
  assert.equal(result.synthesis.reflection, answer);
  assert.ok(!JSON.stringify(progress).includes("private reasoning"));
});

test("long-article readings cover every section before synthesizing", async () => {
  const text = "Opening: access.\n" + "Tools require shared care.\n".repeat(1900) + "ENDING: the shared repair log.";
  const sentSections = [];
  let finalPrompt = "";
  const result = await generateLlamaAnalysis({ text,
    fetchImpl: async (_url, options) => {
      const { messages } = JSON.parse(options.body);
      if (messages[0].content.startsWith("Read this section")) {
        const section = messages[1].content.split("(may begin or end mid-sentence):\n")[1];
        sentSections.push(section);
        return streamedReply(section.includes("ENDING:") ? "The ending proposes a shared repair log." : "This section discusses access and shared care for tools.");
      }
      finalPrompt = messages[1].content;
      return streamedReply(answer);
    },
  });
  assert.equal(sentSections.join(""), text);
  assert.ok(finalPrompt.includes("The ending proposes a shared repair log."));
  assert.equal(result.trace.sections, sentSections.length);
  assert.equal(result.trace.readingMode, "section-readings");
});

test("UTF-8 section boundaries preserve all characters", () => {
  const text = "Repair 🌱 工具\n".repeat(20);
  const sections = splitArticle(text, 37);
  assert.equal(sections.join(""), text);
  assert.ok(sections.every((section) => Buffer.byteLength(section) <= 37));
});

test("unavailable Llama produces actionable guidance", async () => {
  await assert.rejects(generateLlamaAnalysis({ text: "An article", fetchImpl: async () => { throw new Error("ECONNREFUSED"); } }), /Open Llama or run llama serve/);
});

test("missing models, empty responses, and incomplete responses fail explicitly", async () => {
  await assert.rejects(generateLlamaAnalysis({ text: "An article", fetchImpl: async () => new Response("model not found", { status: 404 }) }), /model not found/);
  await assert.rejects(generateLlamaAnalysis({ text: "An article", fetchImpl: async () => streamedReply("") }), /no response text/);
  await assert.rejects(generateLlamaAnalysis({ text: "An article", fetchImpl: async () => streamedReply(answer, { done: false }) }), /before finishing/);
  await assert.rejects(generateLlamaAnalysis({ text: "An article", fetchImpl: async () => streamedReply(answer, { done_reason: "length" }) }), /output limit/);
});

test("oversized articles are rejected rather than truncated", async () => {
  await assert.rejects(generateLlamaAnalysis({ text: "x".repeat(200001), fetchImpl: async () => assert.fail("Must not call Llama") }), /200 KB/);
});

test("a retry retains the full article and its late details", async () => {
  let calls = 0;
  const text = "The article concerns access and maintenance. The ending proposes a shared repair log.";
  const result = await generateLlamaAnalysis({ text, fetchImpl: async (_url, options) => {
    const { messages } = JSON.parse(options.body);
    assert.ok(messages[1].content.includes(text));
    return streamedReply(++calls === 1 ? "Too short." : answer);
  } });
  assert.equal(calls, 2);
  assert.equal(result.trace.retried, true);
  assert.equal(result.trace.valid, true);
});

test("unsupported quotation marks are refined or removed instead of discarding the response", async () => {
  const invented = answer.replace("access and maintenance", '“access guarantees maintenance”');
  assert.equal(validateArticleResponse(invented, "The article concerns access and maintenance.").valid, false);
  let calls = 0;
  const result = await generateLlamaAnalysis({ text: "The article concerns access and maintenance.", fetchImpl: async () => streamedReply(++calls === 1 ? invented : answer) });
  assert.equal(result.trace.retried, true);
  assert.equal(result.synthesis.reflection, answer);
  const repeated = await generateLlamaAnalysis({ text: "The article concerns access and maintenance.", fetchImpl: async () => streamedReply(invented) });
  assert.equal(repeated.synthesis.reflection, invented.replace('“access guarantees maintenance”', 'access guarantees maintenance'));
  assert.equal(repeated.trace.quotationMarksRemoved, 1);
});

test("conceptual labels become plain prose while real source quotations are preserved", () => {
  assert.deepEqual(prepareArticleResponse('The “shared horizon” grows from “open access”.', 'The article discusses open access.'), {
    text: 'The shared horizon grows from “open access”.', quotationMarksRemoved: 1,
  });
});

test("general first-person plural language no longer blocks re-analysis", async () => {
  const plural = answer.replace("Treating repair", "Our understanding of repair");
  let calls = 0;
  const result = await generateLlamaAnalysis({ text: "An article about access and maintenance.", fetchImpl: async () => {
    calls++;
    return streamedReply(plural);
  } });
  assert.equal(result.synthesis.reflection, plural);
  assert.equal(result.trace.valid, true);
  assert.equal(calls, 1);
});

test("style preferences do not discard a complete response after refinement", async () => {
  const withoutQuestions = answer.replace("How might a workshop make maintenance visible without turning it into a barrier to entry?", "Making maintenance visible can change what participation means.");
  const result = await generateLlamaAnalysis({ text: "An article about access and maintenance.", fetchImpl: async () => streamedReply(withoutQuestions) });
  assert.equal(result.synthesis.reflection, withoutQuestions);
  assert.equal(result.trace.retried, true);
  assert.equal(result.trace.valid, false);
  assert.match(result.trace.validationReason, /open question/);
});

test("an optional refinement failure retains the first complete response", async () => {
  const prose = answer.replace("How might a workshop make maintenance visible without turning it into a barrier to entry?", "Making maintenance visible can change what participation means.");
  let calls = 0;
  const result = await generateLlamaAnalysis({ text: "An article about access and maintenance.", fetchImpl: async () => {
    if (++calls === 1) return streamedReply(prose);
    throw new Error("Connection lost during refinement");
  } });
  assert.equal(result.synthesis.reflection, prose);
  assert.ok(result.trace.refinementError);
});
