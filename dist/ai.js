import { AI } from "./config.js";
import { requireLocalModelId } from "./model-config.js";

/* =========================================================
   TRANSFORMERS.JS
   ========================================================= */

let transformersPromise = null;

async function getTransformers() {
  if (!transformersPromise) {
    transformersPromise = import("@huggingface/transformers").then(
      (transformers) => {
        const { env, LogLevel } = transformers;

        /*
          MODELS LIVE HERE:

          public/models/

          Vite exposes that directory as:

          /models/
        */

        env.allowLocalModels = true;
        env.allowRemoteModels = false;
        env.localModelPath = "/models/";
        env.useBrowserCache = true;

        /*
          Silence Transformers.js internal logging.
        */

        if (LogLevel && LogLevel.NONE !== undefined) {
          env.logLevel = LogLevel.NONE;
        }

        return transformers;
      },
    );
  }

  return transformersPromise;
}

/* =========================================================
   MODEL STATE
   ========================================================= */

let extractor = null;

let extractorPromise = null;

const runtime = {
  embedding: {
    model: AI.embeddingModel,
    device: null,
    dtype: null,
    loadMs: null,
  },
};

/* =========================================================
   DEVICE
   ========================================================= */

function requireWebGPU() {
  if (!navigator.gpu) {
    throw new Error(
      "The optional local embedding model requires WebGPU.",
    );
  }

  return "webgpu";
}

function runtimeSlot(kind) {
  return runtime.embedding;
}

/* =========================================================
   QUIET MODEL-LOAD PROGRESS
   ========================================================= */

const loadProgressState = new Map();

function shouldForwardLoadProgress(kind, info) {
  if (info.status === "ready" || info.status === "done") {
    return true;
  }

  if (info.status !== "progress") {
    return false;
  }

  const file = info.file || "model";
  const key = `${kind}:${file}`;

  const percent = Math.floor(Number(info.progress || 0));

  const previous = loadProgressState.get(key);

  if (previous === undefined || percent === 100 || percent >= previous + 10) {
    loadProgressState.set(key, percent);

    return true;
  }

  return false;
}

/* =========================================================
   LOCAL MODEL LOADING
   ========================================================= */

async function loadLocalPipeline(kind, model, onProgress = () => {}) {
  const modelId = requireLocalModelId(kind, model);

  const { pipeline } = await getTransformers();

  const device = requireWebGPU();

  /*
    Local q4f16 only.

    No remote fallback.
    No WASM fallback.
  */

  const dtype = "q4f16";

  const started = performance.now();

  onProgress({
    stage: "loading",
    pipeline: kind,
    model: modelId,
    device,
    dtype,
    local: true,
    progress: 0,
  });

  try {
    const pipe = await pipeline(kind, modelId, {
      device,
      dtype,

      progress_callback: (info) => {
        if (!shouldForwardLoadProgress(kind, info)) {
          return;
        }

        onProgress({
          ...info,

          stage: "loading",
          pipeline: kind,
          model: modelId,
          device,
          dtype,
          local: true,
        });
      },
    });

    const slot = runtimeSlot(kind);

    slot.model = modelId;
    slot.device = device;
    slot.dtype = dtype;
    slot.loadMs = performance.now() - started;

    return pipe;
  } catch (error) {
    console.error(`[AI] failed to load ${kind}`, error);

    throw new Error(
      [
        `Could not load local ${kind} model "${modelId}". `,
        `Make sure its q4f16 files exist under `,
        `/models/${modelId}/. `,
        error?.message || String(error),
      ].join(""),
    );
  }
}

/* =========================================================
   EMBEDDING MODEL
   ========================================================= */

async function ensureExtractor(onProgress = () => {}) {
  if (extractor) {
    return extractor;
  }

  if (extractorPromise) {
    return extractorPromise;
  }

  extractorPromise = loadLocalPipeline(
    "feature-extraction",
    AI.embeddingModel,
    onProgress,
  );

  try {
    extractor = await extractorPromise;

    return extractor;
  } finally {
    extractorPromise = null;
  }
}

/* =========================================================
   EMBEDDING
   ========================================================= */

async function generateEmbedding(title, noteText, onProgress) {
  try {
    const activeExtractor = await ensureExtractor(onProgress);

    const source = `${title}\n${noteText}`.trim().slice(0, 12000);

    if (!source) {
      return {
        embedding: [],
        ms: null,
      };
    }

    const started = performance.now();

    const result = await activeExtractor(source, {
      pooling: "mean",
      normalize: true,
    });

    return {
      embedding: Array.from(result.data),

      ms: performance.now() - started,
    };
  } catch (error) {
    /*
      Embeddings should never block writing.
    */

    console.warn("[AI] embedding unavailable", error);

    return {
      embedding: [],
      ms: null,
    };
  }
}

/* Synthesis runs through the loopback server; embeddings stay in the browser. */
async function generateReflection(title, text, onProgress) {
  onProgress({ stage: "loading", model: AI.synthesisModel, local: true });
  let response;
  try {
    response = await fetch("/api/analysis/generate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title, text }),
    });
  } catch {
    throw new Error("Could not reach the local app server. Restart it and run analysis again.");
  }
  if (!response.ok) {
    const error = await response.json();
    throw new Error(error.error || "Local synthesis failed.");
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let pending = "";
  let result = null;
  function consume(line) {
    if (!line.trim()) return;
    const event = JSON.parse(line);
    if (event.error) throw new Error(event.error);
    if (event.result) result = event.result;
    if (event.progress) onProgress(event.progress);
  }
  try {
    while (true) {
      const { value, done } = await reader.read();
      pending += decoder.decode(value, { stream: !done });
      const lines = pending.split("\n");
      pending = lines.pop();
      for (const line of lines) consume(line);
      if (done) break;
    }
    consume(pending);
  } finally {
    await reader.cancel();
  }
  if (!result) throw new Error("Local synthesis ended before returning a response.");
  return result;
}

export async function analyzeLocally(title, noteText, onProgress = () => {}) {
  const [synthesis, embedding] = await Promise.all([
    generateReflection(title, noteText, onProgress),
    generateEmbedding(title, noteText, () => {}),
  ]);
  return {
    ...synthesis,
    embedding: embedding.embedding,
    embeddingModel: AI.embeddingModel,
    trace: {
      ...synthesis.trace,
      embeddingMs: embedding.ms,
      embeddingModel: AI.embeddingModel,
      embeddingDevice: runtime.embedding.device,
      embeddingDtype: runtime.embedding.dtype,
    },
  };
}
