export function cosineSimilarity(left, right) {
  if (!Array.isArray(left) || !Array.isArray(right) || left.length === 0 || left.length !== right.length) {
    throw new Error("Embedding vectors must be non-empty arrays with equal dimensions.");
  }

  let dot = 0;
  let leftNorm = 0;
  let rightNorm = 0;
  for (let index = 0; index < left.length; index += 1) {
    const leftValue = Number(left[index]);
    const rightValue = Number(right[index]);
    if (!Number.isFinite(leftValue) || !Number.isFinite(rightValue)) {
      throw new Error("Embedding vectors may only contain finite numbers.");
    }
    dot += leftValue * rightValue;
    leftNorm += leftValue * leftValue;
    rightNorm += rightValue * rightValue;
  }

  if (leftNorm === 0 || rightNorm === 0) return 0;
  return dot / (Math.sqrt(leftNorm) * Math.sqrt(rightNorm));
}

export function rankDocuments(queryEmbedding, documentEmbeddings) {
  return Object.entries(documentEmbeddings)
    .map(([id, embedding]) => ({ id, score: cosineSimilarity(queryEmbedding, embedding) }))
    .sort((left, right) => right.score - left.score || left.id.localeCompare(right.id));
}

export function evaluateRetrieval({ cases, queryEmbeddings, documentEmbeddings, topK = 5 }) {
  if (!Array.isArray(cases) || cases.length === 0) {
    throw new Error("At least one benchmark case is required.");
  }
  if (!Number.isInteger(topK) || topK < 1) {
    throw new Error("topK must be a positive integer.");
  }

  let recallSum = 0;
  let reciprocalRankSum = 0;
  const results = cases.map((testCase) => {
    const queryEmbedding = queryEmbeddings[testCase.id];
    if (!queryEmbedding) throw new Error(`Missing query embedding for case ${testCase.id}.`);
    if (!Array.isArray(testCase.relevantIds) || testCase.relevantIds.length === 0) {
      throw new Error(`Case ${testCase.id} must declare at least one relevant document.`);
    }

    const ranked = rankDocuments(queryEmbedding, documentEmbeddings);
    const topIds = ranked.slice(0, topK).map((item) => item.id);
    const relevant = new Set(testCase.relevantIds);
    const retrievedRelevant = topIds.filter((id) => relevant.has(id));
    const recall = retrievedRelevant.length / relevant.size;
    const firstRelevantIndex = ranked.findIndex((item) => relevant.has(item.id));
    const reciprocalRank = firstRelevantIndex === -1 ? 0 : 1 / (firstRelevantIndex + 1);
    recallSum += recall;
    reciprocalRankSum += reciprocalRank;

    return {
      id: testCase.id,
      recallAtK: recall,
      reciprocalRank,
      topIds,
    };
  });

  return {
    caseCount: cases.length,
    topK,
    recallAtK: recallSum / cases.length,
    meanReciprocalRank: reciprocalRankSum / cases.length,
    results,
  };
}

