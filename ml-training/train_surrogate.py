#!/usr/bin/env python3
"""MLP surrogate trainer for nuclear reactor simulation predictions."""

import csv
import json
import math
import random
import struct
import sys
import time


def load_dataset(path):
    """Load dataset from CSV, returning inputs and targets as lists of lists."""
    inputs = []
    targets = []
    with open(path, 'r', encoding='utf-8-sig') as f:
        reader = csv.DictReader(f)
        for row in reader:
            # Columns 1-8 are inputs
            inputs.append([
                float(row['archFlag']),
                float(row['rodPosition']),
                float(row['pumpFlow']),
                float(row['thermalPowerNorm']),
                float(row['fuelTempNorm']),
                float(row['coolantTempNorm']),
                float(row['reactivityNorm']),
                float(row['dFuelTempDtNorm'])
            ])
            # Column 9 is predictedFuelTemp10s (target 1)
            # Column 10 is timeToThresholdSec (target 2)
            # Column 11 is optimalRodPos (target 3)
            targets.append([
                float(row['predictedFuelTemp10s']),
                float(row['timeToThresholdSec']),
                float(row['optimalRodPos'])
            ])
    return inputs, targets


def mean(values):
    """Compute arithmetic mean of a list."""
    if not values:
        return 0.0
    return sum(values) / len(values)


def std(values):
    """Compute population standard deviation of a list."""
    if not values:
        return 0.0
    m = mean(values)
    variance = sum((x - m) ** 2 for x in values) / len(values)
    return math.sqrt(variance)


def column_stats(data, col_idx):
    """Extract a column and compute mean and std."""
    col = [row[col_idx] for row in data]
    return mean(col), std(col)


def standardise(data, col_stats):
    """Standardise data using per-column mean and std."""
    result = []
    for row in data:
        std_row = []
        for i, val in enumerate(row):
            m, s = col_stats[i]
            s = s if s >= 1e-8 else 1.0
            std_row.append((val - m) / s)
        result.append(std_row)
    return result


def xavier_limit(fan_in, fan_out):
    """Compute Xavier uniform limit: sqrt(6 / (fan_in + fan_out))."""
    return math.sqrt(6.0 / (fan_in + fan_out))


def relu(x):
    """ReLU activation function."""
    return x if x > 0 else 0.0


def float32_round(value):
    """Round to float32 precision using struct pack/unpack."""
    return struct.unpack('f', struct.pack('f', value))[0]


def json_round(value):
    """Round to 9 significant decimal digits for compact JSON output.
    This fits in ~7-9 chars vs 10-17 for full float64 repr.
    Nine significant digits round-trip float32 exactly."""
    return float(f"{value:.9g}")


class MLP:
    """Multi-layer perceptron with 3 layers: 8->32->16->3."""

    def __init__(self, rng):
        """Initialize network with Xavier uniform weights, zero biases."""
        # Layer 1: 8 -> 32
        limit1 = xavier_limit(8, 32)
        self.w1 = [[float32_round(rng.uniform(-limit1, limit1)) for _ in range(8)] for _ in range(32)]
        self.b1 = [0.0] * 32

        # Layer 2: 32 -> 16
        limit2 = xavier_limit(32, 16)
        self.w2 = [[float32_round(rng.uniform(-limit2, limit2)) for _ in range(32)] for _ in range(16)]
        self.b2 = [0.0] * 16

        # Layer 3: 16 -> 3
        limit3 = xavier_limit(16, 3)
        self.w3 = [[float32_round(rng.uniform(-limit3, limit3)) for _ in range(16)] for _ in range(3)]
        self.b3 = [0.0] * 3

    def forward(self, x):
        """Forward pass through the network, returning output and activations."""
        # Layer 1
        z1 = [self.b1[o] + sum(self.w1[o][i] * x[i] for i in range(8)) for o in range(32)]
        a1 = [relu(z) for z in z1]

        # Layer 2
        z2 = [self.b2[o] + sum(self.w2[o][i] * a1[i] for i in range(32)) for o in range(16)]
        a2 = [relu(z) for z in z2]

        # Layer 3 (linear output)
        z3 = [self.b3[o] + sum(self.w3[o][i] * a2[i] for i in range(16)) for o in range(3)]

        return z3, (x, z1, a1, z2, a2, z3)

    def huber_loss(self, pred, target, delta=1.0):
        """Compute Huber loss on a single sample."""
        error = pred - target
        abs_error = abs(error)
        if abs_error <= delta:
            return 0.5 * error * error
        return delta * (abs_error - 0.5 * delta)

    def compute_loss(self, inputs, targets, delta=1.0):
        """Compute average Huber loss over dataset."""
        total = 0.0
        for x, y in zip(inputs, targets):
            pred, _ = self.forward(x)
            for i in range(3):
                total += self.huber_loss(pred[i], y[i], delta)
        return total / (len(inputs) * 3)

    def backward(self, cache, target, delta=1.0):
        """Backpropagate error and return gradients for all parameters."""
        x, z1, a1, z2, a2, z3 = cache

        # Output layer gradient
        dz3 = [0.0] * 3
        for i in range(3):
            error = z3[i] - target[i]
            abs_error = abs(error)
            if abs_error <= delta:
                dz3[i] = error
            else:
                dz3[i] = delta if error > 0 else -delta

        # Gradients for layer 3
        dw3 = [[dz3[o] * a2[i] for i in range(16)] for o in range(3)]
        db3 = dz3[:]

        # Backprop to layer 2
        da2 = [sum(dz3[o] * self.w3[o][i] for o in range(3)) for i in range(16)]
        dz2 = [da2[i] * (1.0 if a2[i] > 0 else 0.0) for i in range(16)]

        # Gradients for layer 2
        dw2 = [[dz2[o] * a1[i] for i in range(32)] for o in range(16)]
        db2 = dz2[:]

        # Backprop to layer 1
        da1 = [sum(dz2[o] * self.w2[o][i] for o in range(16)) for i in range(32)]
        dz1 = [da1[i] * (1.0 if a1[i] > 0 else 0.0) for i in range(32)]

        # Gradients for layer 1
        dw1 = [[dz1[o] * x[i] for i in range(8)] for o in range(32)]
        db1 = dz1[:]

        return dw1, db1, dw2, db2, dw3, db3


def train(model, inputs, targets, rng, epochs, batch_size, lr, beta1, beta2, eps, huber_delta):
    """Train model with Adam optimizer, one update per mini-batch."""
    t = 0  # Time step for Adam

    # Initialize Adam moments for each parameter
    adam_state = {
        'm': {'w': [None, None, None], 'b': [None, None, None]},
        'v': {'w': [None, None, None], 'b': [None, None, None]}
    }

    for i in range(3):
        w = getattr(model, f'w{i+1}')
        b = getattr(model, f'b{i+1}')
        adam_state['m']['w'][i] = [[0.0] * len(row) for row in w]
        adam_state['v']['w'][i] = [[0.0] * len(row) for row in w]
        adam_state['m']['b'][i] = [0.0] * len(b)
        adam_state['v']['b'][i] = [0.0] * len(b)

    prev_loss = float('inf')

    for epoch in range(1, epochs + 1):
        # Shuffle data using the same RNG instance
        indices = list(range(len(inputs)))
        rng.shuffle(indices)

        total_loss = 0.0
        n_batches = (len(inputs) + batch_size - 1) // batch_size

        for batch_idx in range(n_batches):
            batch_start = batch_idx * batch_size
            batch_end = min(batch_start + batch_size, len(inputs))
            batch_indices = indices[batch_start:batch_end]
            actual_batch_size = len(batch_indices)

            # Accumulate gradients over the batch
            accumulated_dw1 = [[[0.0] * 8 for _ in range(32)] for _ in range(3)]
            accumulated_db1 = [[0.0] * 32 for _ in range(3)]
            accumulated_dw2 = [[[0.0] * 32 for _ in range(16)] for _ in range(3)]
            accumulated_db2 = [[0.0] * 16 for _ in range(3)]
            accumulated_dw3 = [[[0.0] * 16 for _ in range(3)] for _ in range(3)]
            accumulated_db3 = [[0.0] * 3 for _ in range(3)]

            batch_loss = 0.0

            for idx in batch_indices:
                x = inputs[idx]
                y = targets[idx]

                # Forward pass
                pred, cache = model.forward(x)

                # Compute loss
                for i in range(3):
                    batch_loss += model.huber_loss(pred[i], y[i], huber_delta)

                # Backward pass
                dw1, db1, dw2, db2, dw3, db3 = model.backward(cache, y, huber_delta)

                # Accumulate gradients
                for o in range(32):
                    for i in range(8):
                        accumulated_dw1[0][o][i] += dw1[o][i]
                for o in range(32):
                    accumulated_db1[0][o] += db1[o]

                for o in range(16):
                    for i in range(32):
                        accumulated_dw2[1][o][i] += dw2[o][i]
                for o in range(16):
                    accumulated_db2[1][o] += db2[o]

                for o in range(3):
                    for i in range(16):
                        accumulated_dw3[2][o][i] += dw3[o][i]
                for o in range(3):
                    accumulated_db3[2][o] += db3[o]

                total_loss += batch_loss

            # Average gradients
            for o in range(32):
                for i in range(8):
                    accumulated_dw1[0][o][i] /= actual_batch_size
                for o in range(32):
                    accumulated_db1[0][o] /= actual_batch_size

            for o in range(16):
                for i in range(32):
                    accumulated_dw2[1][o][i] /= actual_batch_size
                for o in range(16):
                    accumulated_db2[1][o] /= actual_batch_size

            for o in range(3):
                for i in range(16):
                    accumulated_dw3[2][o][i] /= actual_batch_size
                for o in range(3):
                    accumulated_db3[2][o] /= actual_batch_size

            # Adam updates
            t += 1

            # Update w1
            for o in range(32):
                for i in range(8):
                    g = accumulated_dw1[0][o][i]
                    m = adam_state['m']['w'][0][o][i]
                    v = adam_state['v']['w'][0][o][i]
                    m = beta1 * m + (1 - beta1) * g
                    v = beta2 * v + (1 - beta2) * g * g
                    m_hat = m / (1 - beta1 ** t)
                    v_hat = v / (1 - beta2 ** t)
                    model.w1[o][i] -= lr * m_hat / (math.sqrt(v_hat) + eps)
                    adam_state['m']['w'][0][o][i] = m
                    adam_state['v']['w'][0][o][i] = v

            # Update b1
            for o in range(32):
                g = accumulated_db1[0][o]
                m = adam_state['m']['b'][0][o]
                v = adam_state['v']['b'][0][o]
                m = beta1 * m + (1 - beta1) * g
                v = beta2 * v + (1 - beta2) * g * g
                m_hat = m / (1 - beta1 ** t)
                v_hat = v / (1 - beta2 ** t)
                model.b1[o] -= lr * m_hat / (math.sqrt(v_hat) + eps)
                adam_state['m']['b'][0][o] = m
                adam_state['v']['b'][0][o] = v

            # Update w2
            for o in range(16):
                for i in range(32):
                    g = accumulated_dw2[1][o][i]
                    m = adam_state['m']['w'][1][o][i]
                    v = adam_state['v']['w'][1][o][i]
                    m = beta1 * m + (1 - beta1) * g
                    v = beta2 * v + (1 - beta2) * g * g
                    m_hat = m / (1 - beta1 ** t)
                    v_hat = v / (1 - beta2 ** t)
                    model.w2[o][i] -= lr * m_hat / (math.sqrt(v_hat) + eps)
                    adam_state['m']['w'][1][o][i] = m
                    adam_state['v']['w'][1][o][i] = v

            # Update b2
            for o in range(16):
                g = accumulated_db2[1][o]
                m = adam_state['m']['b'][1][o]
                v = adam_state['v']['b'][1][o]
                m = beta1 * m + (1 - beta1) * g
                v = beta2 * v + (1 - beta2) * g * g
                m_hat = m / (1 - beta1 ** t)
                v_hat = v / (1 - beta2 ** t)
                model.b2[o] -= lr * m_hat / (math.sqrt(v_hat) + eps)
                adam_state['m']['b'][1][o] = m
                adam_state['v']['b'][1][o] = v

            # Update w3
            for o in range(3):
                for i in range(16):
                    g = accumulated_dw3[2][o][i]
                    m = adam_state['m']['w'][2][o][i]
                    v = adam_state['v']['w'][2][o][i]
                    m = beta1 * m + (1 - beta1) * g
                    v = beta2 * v + (1 - beta2) * g * g
                    m_hat = m / (1 - beta1 ** t)
                    v_hat = v / (1 - beta2 ** t)
                    model.w3[o][i] -= lr * m_hat / (math.sqrt(v_hat) + eps)
                    adam_state['m']['w'][2][o][i] = m
                    adam_state['v']['w'][2][o][i] = v

            # Update b3
            for o in range(3):
                g = accumulated_db3[2][o]
                m = adam_state['m']['b'][2][o]
                v = adam_state['v']['b'][2][o]
                m = beta1 * m + (1 - beta1) * g
                v = beta2 * v + (1 - beta2) * g * g
                m_hat = m / (1 - beta1 ** t)
                v_hat = v / (1 - beta2 ** t)
                model.b3[o] -= lr * m_hat / (math.sqrt(v_hat) + eps)
                adam_state['m']['b'][2][o] = m
                adam_state['v']['b'][2][o] = v

        # Round weights to float32 precision
        for i in range(3):
            w = getattr(model, f'w{i+1}')
            for o in range(len(w)):
                for j in range(len(w[o])):
                    w[o][j] = float32_round(w[o][j])
            b = getattr(model, f'b{i+1}')
            for o in range(len(b)):
                b[o] = float32_round(b[o])

        epoch_loss = total_loss / (len(inputs) * 3)
        print(f"Epoch {epoch}: {epoch_loss:.6f}", file=sys.stderr)


def compute_mae(model, inputs, targets_raw, target_stats):
    """Compute MAE for predictedFuelTemp10s denormalised to Celsius."""
    errors = []
    for x, y_raw in zip(inputs, targets_raw):
        pred, _ = model.forward(x)
        # Only the first target: predictedFuelTemp10s
        # Denormalise prediction
        m, s = target_stats[0]
        s = s if s >= 1e-8 else 1.0
        pred_denorm = pred[0] * s + m
        # Compare against raw target
        actual_denorm = y_raw[0]
        errors.append(abs(pred_denorm - actual_denorm))
    return sum(errors) / len(errors)


def main():
    start_time = time.time()

    # Load dataset
    inputs_raw, targets_raw = load_dataset('ml-training/dataset.csv')

    # Compute statistics
    input_stats = [column_stats(inputs_raw, i) for i in range(8)]
    target_stats = [column_stats(targets_raw, i) for i in range(3)]

    # Standardise
    inputs_std = standardise(inputs_raw, input_stats)
    targets_std = standardise(targets_raw, target_stats)

    # Create single RNG instance - use for initialization and shuffling
    rng = random.Random(20261128)

    # Initialize model - uses rng
    model = MLP(rng)

    # Train - uses same rng for shuffling
    train(
        model, inputs_std, targets_std, rng,
        epochs=60,
        batch_size=64,
        lr=0.001,
        beta1=0.9,
        beta2=0.999,
        eps=1e-8,
        huber_delta=1.0
    )

    end_time = time.time()
    runtime = end_time - start_time

    # Extract input stats
    input_mean = [json_round(float32_round(x)) for x in (s[0] for s in input_stats)]
    input_std = [json_round(float32_round(x)) for x in (s[1] for s in input_stats)]
    target_mean = [json_round(float32_round(x)) for x in (s[0] for s in target_stats)]
    target_std = [json_round(float32_round(x)) for x in (s[1] for s in target_stats)]

    # Copy weights and apply json_round to all values
    w1_out = [[json_round(w) for w in row] for row in model.w1]
    b1_out = [json_round(b) for b in model.b1]
    w2_out = [[json_round(w) for w in row] for row in model.w2]
    b2_out = [json_round(b) for b in model.b2]
    w3_out = [[json_round(w) for w in row] for row in model.w3]
    b3_out = [json_round(b) for b in model.b3]

    # Build output structure
    output = {
        "meta": {
            "architecture": "mlp-8-32-16-3",
            "activation": "relu",
            "seed": 20261128,
            "epochs": 60,
            "learningRate": 0.001,
            "batchSize": 64,
            "huberDelta": 1.0,
            "scenarios": 5000,
            "datasetSubStepS": 0.001,
            "labelHorizonSec": 10,
            "thresholdHorizonSec": 30
        },
        "inputMean": input_mean,
        "inputStd": input_std,
        "targetMean": target_mean,
        "targetStd": target_std,
        "layers": [
            {
                "inputSize": 8,
                "outputSize": 32,
                "weights": w1_out,
                "biases": b1_out
            },
            {
                "inputSize": 32,
                "outputSize": 16,
                "weights": w2_out,
                "biases": b2_out
            },
            {
                "inputSize": 16,
                "outputSize": 3,
                "weights": w3_out,
                "biases": b3_out
            }
        ]
    }

    # Write output
    with open('src/data/modelWeights.json', 'w') as f:
        json.dump(output, f, indent=2)
        f.write('\n')

    # Report metrics
    final_loss = model.compute_loss(inputs_std, targets_std, 1.0)
    mae = compute_mae(model, inputs_std, targets_raw, target_stats)

    print(f"\n=== Training Complete ===", file=sys.stderr)
    print(f"Runtime: {runtime:.2f} seconds", file=sys.stderr)
    print(f"Final loss: {final_loss:.6f}", file=sys.stderr)
    print(f"Final training MAE (denormalised fuel temp): {mae:.2f} C", file=sys.stderr)


if __name__ == '__main__':
    main()