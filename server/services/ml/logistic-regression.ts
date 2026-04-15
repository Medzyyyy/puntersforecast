/**
 * Logistic Regression Trainer (Phase 3)
 * 
 * Learns optimal feature weights from historical prediction outcomes.
 * Uses gradient descent with L2 regularization to prevent overfitting.
 * 
 * Model:
 * - Binary classification: home win (1) vs away win (0)
 * - Sigmoid function: P(home win) = 1 / (1 + exp(-z))
 * - z = w0 + w1*elo + w2*stats + w3*injury + w4*h2h + w5*rest + w6*home
 * 
 * Training:
 * - Gradient descent with learning rate decay
 * - L2 regularization to prevent weight explosion
 * - Early stopping if convergence detected
 * - Minimum 100 samples required for stable training
 */

import type { PredictionFeatures } from "./feature-extraction";
import { featuresToVector, FEATURE_NAMES, ENHANCED_FEATURE_NAMES, PATTERN_FEATURE_NAMES, FBREF_FEATURE_NAMES, TRANSFER_FEATURE_NAMES } from "./feature-extraction";

export interface TrainingExample {
  features: PredictionFeatures;
  outcome: number; // 1 = home win, 0 = away win (draws excluded)
}

export interface ModelWeights {
  intercept: number;
  coefficients: Record<string, number>;
}

export interface TrainingMetrics {
  finalLoss: number;
  iterations: number;
  converged: boolean;
  trainingAccuracy: number;
}

/**
 * Sigmoid activation function
 * Maps any real number to (0, 1) probability
 */
function sigmoid(z: number): number {
  return 1 / (1 + Math.exp(-z));
}

/**
 * Compute prediction using current weights
 * 
 * @param features - Feature vector
 * @param weights - Current model weights
 * @returns Probability of home win (0 to 1)
 */
function predict(features: number[], weights: number[]): number {
  // z = w0 + w1*x1 + w2*x2 + ... + wn*xn
  const z = weights[0] + features.reduce((sum, f, i) => sum + f * weights[i + 1], 0);
  return sigmoid(z);
}

/**
 * Compute log loss (cross-entropy loss) with L2 regularization
 * 
 * @param X - Feature matrix (each row is a sample)
 * @param y - Target vector (1 or 0)
 * @param weights - Current model weights
 * @param lambda - L2 regularization strength
 * @returns Average log loss
 */
function computeLoss(X: number[][], y: number[], weights: number[], lambda: number): number {
  const m = X.length;
  let loss = 0;
  
  for (let i = 0; i < m; i++) {
    const pred = predict(X[i], weights);
    // Cross-entropy: -[y*log(p) + (1-y)*log(1-p)]
    loss += -y[i] * Math.log(pred + 1e-15) - (1 - y[i]) * Math.log(1 - pred + 1e-15);
  }
  
  // Add L2 regularization term (exclude intercept)
  const l2Term = lambda * weights.slice(1).reduce((sum, w) => sum + w * w, 0);
  
  return (loss / m) + l2Term;
}

/**
 * Compute gradients using batch gradient descent
 * 
 * @param X - Feature matrix
 * @param y - Target vector
 * @param weights - Current model weights
 * @param lambda - L2 regularization strength
 * @returns Gradient vector
 */
function computeGradients(X: number[][], y: number[], weights: number[], lambda: number): number[] {
  const m = X.length;
  const gradients = new Array(weights.length).fill(0);
  
  for (let i = 0; i < m; i++) {
    const pred = predict(X[i], weights);
    const error = pred - y[i];
    
    // Gradient for intercept (no regularization)
    gradients[0] += error;
    
    // Gradients for features (with L2 regularization)
    for (let j = 0; j < X[i].length; j++) {
      gradients[j + 1] += error * X[i][j];
    }
  }
  
  // Average gradients and add L2 regularization (exclude intercept)
  gradients[0] /= m;
  for (let j = 1; j < gradients.length; j++) {
    gradients[j] = (gradients[j] / m) + (lambda * weights[j]);
  }
  
  return gradients;
}

/**
 * Train logistic regression model using gradient descent
 * 
 * @param examples - Training examples (home wins and away wins only, no draws)
 * @param options - Training hyperparameters
 * @returns Trained model weights and metrics
 */
export function trainLogisticRegression(
  examples: TrainingExample[],
  options: {
    learningRate?: number;
    lambda?: number;      // L2 regularization strength
    maxIterations?: number;
    convergenceThreshold?: number;
    useEnhancedFeatures?: boolean; // Use player-stats-based features
    usePatternFeatures?: boolean;  // Use pattern recognition features (Phase 5)
  } = {}
): { weights: ModelWeights; metrics: TrainingMetrics } {
  const {
    learningRate = 0.1,
    lambda = 0.01,
    maxIterations = 1000,
    convergenceThreshold = 1e-6,
    useEnhancedFeatures = false,
    usePatternFeatures = false,
  } = options;
  
  // Choose feature names based on model type.
  // PATTERN mode uses TRANSFER_FEATURE_NAMES (23 features = core 6 + enhanced 8 + pattern 4 + fbref 3 + transfer 2)
  // so the weight vector dimensions exactly match featuresToVector(..., usePatternFeatures=true) output.
  const featureNames = usePatternFeatures
    ? TRANSFER_FEATURE_NAMES
    : useEnhancedFeatures
      ? ENHANCED_FEATURE_NAMES
      : FEATURE_NAMES;

  const modelLabel = usePatternFeatures ? 'PATTERN+TRANSFER' : useEnhancedFeatures ? 'ENHANCED' : 'CORE';
  
  console.log(`[LR TRAINER] Training ${modelLabel} model on ${examples.length} samples`);
  console.log(`[LR TRAINER] Features: ${featureNames.length} (${featureNames.join(', ')})`);
  console.log(`[LR TRAINER] Hyperparameters: lr=${learningRate}, lambda=${lambda}, maxIter=${maxIterations}`);
  
  // Convert examples to feature matrix X and target vector y
  const X = examples.map(ex => featuresToVector(ex.features, useEnhancedFeatures || usePatternFeatures, usePatternFeatures));
  const y = examples.map(ex => ex.outcome);
  
  // Initialize weights (small random values) - size depends on number of features
  let weights = new Array(featureNames.length + 1).fill(0).map(() => (Math.random() - 0.5) * 0.01);
  
  let prevLoss = Infinity;
  let iteration = 0;
  let converged = false;
  
  // Gradient descent loop
  for (iteration = 0; iteration < maxIterations; iteration++) {
    // Compute gradients
    const gradients = computeGradients(X, y, weights, lambda);
    
    // Update weights with learning rate decay
    const currentLr = learningRate / (1 + iteration / 100);
    for (let j = 0; j < weights.length; j++) {
      weights[j] -= currentLr * gradients[j];
    }
    
    // Check convergence every 10 iterations
    if (iteration % 10 === 0) {
      const currentLoss = computeLoss(X, y, weights, lambda);
      
      if (iteration % 100 === 0) {
        console.log(`[LR TRAINER] Iteration ${iteration}: loss=${currentLoss.toFixed(4)}`);
      }
      
      if (Math.abs(prevLoss - currentLoss) < convergenceThreshold) {
        converged = true;
        console.log(`[LR TRAINER] Converged at iteration ${iteration}`);
        break;
      }
      
      prevLoss = currentLoss;
    }
  }
  
  // Final loss and training accuracy
  const finalLoss = computeLoss(X, y, weights, lambda);
  const predictions = X.map(x => predict(x, weights) > 0.5 ? 1 : 0);
  const correct = predictions.filter((pred, i) => pred === y[i]).length;
  const trainingAccuracy = correct / y.length;
  
  console.log(`[LR TRAINER] Final loss: ${finalLoss.toFixed(4)}`);
  console.log(`[LR TRAINER] Training accuracy: ${(trainingAccuracy * 100).toFixed(1)}%`);
  console.log(`[LR TRAINER] Learned weights:`, weights);
  
  // Package weights into model format using appropriate feature names
  const modelWeights: ModelWeights = {
    intercept: weights[0],
    coefficients: featureNames.reduce((acc, name, i) => {
      acc[name] = weights[i + 1];
      return acc;
    }, {} as Record<string, number>),
  };
  
  return {
    weights: modelWeights,
    metrics: {
      finalLoss,
      iterations: iteration,
      converged,
      trainingAccuracy,
    },
  };
}

/**
 * Make prediction using learned model weights
 * 
 * @param features - Prediction features
 * @param modelWeights - Trained model weights
 * @param useEnhancedFeatures - Whether to use enhanced features
 * @returns Probability of home win (0 to 1)
 */
export function predictWithModel(
  features: PredictionFeatures,
  modelWeights: ModelWeights,
  useEnhancedFeatures: boolean = false,
  usePatternFeatures: boolean = false
): number {
  // Convert features to vector
  const featureVector = featuresToVector(features, useEnhancedFeatures || usePatternFeatures, usePatternFeatures);
  
  // Choose appropriate feature names.
  // PATTERN mode uses TRANSFER_FEATURE_NAMES (23) to match featuresToVector() output.
  const featureNames = usePatternFeatures
    ? TRANSFER_FEATURE_NAMES
    : useEnhancedFeatures
      ? ENHANCED_FEATURE_NAMES
      : FEATURE_NAMES;
  
  // Build weight array [intercept, w1, w2, ..., wn]
  const weights = [
    modelWeights.intercept,
    ...featureNames.map(name => modelWeights.coefficients[name] || 0),
  ];

  // Runtime assertion: feature vector length must equal feature names count.
  // A mismatch means a dimension bug and will produce undefined/NaN coefficients.
  if (featureVector.length !== featureNames.length) {
    console.error(
      `[LR PREDICT] Dimension mismatch: vector=${featureVector.length} names=${featureNames.length}. Falling back to intercept-only prediction.`
    );
    return 1 / (1 + Math.exp(-modelWeights.intercept));
  }

  // Make prediction using sigmoid
  return predict(featureVector, weights);
}

/**
 * Apply model weights to a pre-computed named feature vector.
 *
 * Used for backtesting where the normalized feature vector was stored at
 * prediction time (via featuresToVector) and we need to re-score it with
 * current model weights without re-computing raw PredictionFeatures.
 *
 * Replicates the weight-application step of predictWithModel() exactly.
 *
 * @param namedVector - Named feature vector (Record<featureName, value>)
 * @param modelWeights - Logistic regression weights (intercept + coefficients)
 * @param featureNames - Ordered feature names to reconstruct the vector (default: TRANSFER_FEATURE_NAMES)
 * @returns Predicted probability (0–1) of the home team winning
 */
export function predictFromNamedVector(
  namedVector: Record<string, number>,
  modelWeights: ModelWeights,
  featureNames: string[] = TRANSFER_FEATURE_NAMES
): number {
  // Build weight array in the same form predictWithModel() uses: [intercept, w1, w2, ..., wn]
  const weights = [
    modelWeights.intercept,
    ...featureNames.map(name => modelWeights.coefficients[name] || 0),
  ];
  // Reconstruct ordered feature array from named vector (missing keys default to 0)
  const featureVector = featureNames.map(name => namedVector[name] ?? 0);

  if (featureVector.length !== featureNames.length) {
    console.error(
      `[LR BACKTEST] Dimension mismatch: vector=${featureVector.length} names=${featureNames.length}. Falling back to intercept-only prediction.`
    );
    return 1 / (1 + Math.exp(-modelWeights.intercept));
  }

  return predict(featureVector, weights);
}

/**
 * Convert learned coefficients to normalized weights (sum to 1.0)
 * Uses absolute values since we care about importance magnitude
 * 
 * @param coefficients - Learned coefficients from logistic regression
 * @returns Normalized weights that sum to 1.0
 */
export function coefficientsToWeights(coefficients: Record<string, number>): Record<string, number> {
  // Use absolute values (coefficient magnitude indicates importance)
  const absCoeffs = Object.entries(coefficients).reduce((acc, [key, val]) => {
    acc[key] = Math.abs(val);
    return acc;
  }, {} as Record<string, number>);
  
  // Sum of absolute coefficients
  const totalAbs = Object.values(absCoeffs).reduce((sum, val) => sum + val, 0);
  
  // Normalize to sum to 1.0
  const weights = Object.entries(absCoeffs).reduce((acc, [key, val]) => {
    acc[key] = val / totalAbs;
    return acc;
  }, {} as Record<string, number>);
  
  return weights;
}
