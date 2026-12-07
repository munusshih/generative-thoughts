export const AI_MODELS = Object.freeze({
  synthesisModel: "ggml-org/gpt-oss-20b-GGUF:MXFP4",
  embeddingModel: "mixedbread-ai/mxbai-embed-xsmall-v1",
});

export function requireLocalModelId(kind, model) {
  const modelId = String(model || "").trim();

  if (!modelId) {
    throw new Error(
      `No local ${kind} model is configured. Set its model ID in dist/model-config.js.`,
    );
  }

  return modelId;
}
