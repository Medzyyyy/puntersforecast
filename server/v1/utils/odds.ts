export function americanToDecimal(american: number): number {
  if (american > 0) {
    return (american / 100) + 1;
  } else {
    return (100 / Math.abs(american)) + 1;
  }
}

export function decimalToImpliedProb(decimal: number): number {
  if (decimal <= 0) return 0;
  return 1 / decimal;
}

export function removeVig(
  homeImplied: number,
  awayImplied: number
): { homeProb: number; awayProb: number } {
  const total = homeImplied + awayImplied;
  if (total <= 0) return { homeProb: 0.5, awayProb: 0.5 };
  return {
    homeProb: homeImplied / total,
    awayProb: awayImplied / total,
  };
}

export function calculateEdge(modelProb: number, fairImpliedProb: number): number {
  return Math.round((modelProb - fairImpliedProb) * 1000) / 1000;
}

export function confidenceRating(edge: number): 'HIGH' | 'MEDIUM' | 'LOW' {
  const absEdge = Math.abs(edge);
  if (absEdge > 0.07) return 'HIGH';
  if (absEdge >= 0.04) return 'MEDIUM';
  return 'LOW';
}
