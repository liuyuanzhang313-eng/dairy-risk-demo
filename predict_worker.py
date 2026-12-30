# -*- coding: utf-8 -*-
"""Live risk demonstration using the frozen M0 LSTM weights.

Input (stdin JSON): {Parity, Twinning, Prev_Disease_Hist, Days_Dry, BCS,
  Temperature, Humidity, THI, WCT, DTR, Rumination, Activity, Body_Temp,
  CF_Ratio, NDF, Milk_Yield, Milk_Fat, Milk_Protein, FP_Ratio, Conductivity}

Simplification: the user's current values are filled constant across the
frozen input window (D3: D-7..D+3 with milk channels on D0..D+3; P1: D-30..D-1).
Uses frozen weights/normalization/thresholds; not a clinical tool.
"""
import json, os, sys
os.environ.setdefault('TF_CPP_MIN_LOG_LEVEL', '3')
from pathlib import Path
import numpy as np
BASE = Path(__file__).resolve().parent
sys.path.insert(0, str(BASE))
import tensorflow as tf
from model_arch import build_lstm

STATS_PATH = BASE / 'static' / 'data' / 'model_runtime_stats.json'
WEIGHTS = BASE / 'model'
DIS = ['Ketosis', 'Mastitis', 'Metritis', 'Lameness', 'RFM', 'MF', 'DA']
TASKS = {
    'D3': ['Ketosis', 'Mastitis', 'Metritis', 'Lameness'],
    'P1': ['RFM', 'MF'],
}
DL_PARAMS = dict(max_epochs=60, batch_size=128, learning_rate=1e-3, patience=8,
                 lstm_units=32, tcn_filters=32, tcn_kernel=3, tcn_dilations=(1, 2, 4),
                 tr_d_model=32, tr_heads=4, tr_ff=64, tr_blocks=1, static_hidden=16,
                 head_hidden=32, dropout=0.2)


def as_float(v, default):
    try:
        x = float(v)
        if not np.isfinite(x):
            return float(default)
        return x
    except Exception:
        return float(default)


def build_inputs(task, stats, payload):
    ts = stats['tasks'][task]
    defaults = stats['defaults']
    days = ts['days']; n_t = len(days); n_v = ts['seq_shape'][1]
    dyn = stats['dynamic_vars']; milk = stats['milk_vars']
    vals = {}
    for k in dyn + milk + ['Parity', 'Twinning', 'Prev_Disease_Hist', 'Days_Dry', 'BCS']:
        vals[k] = as_float(payload.get(k), defaults.get(k, 0.0))
    seq = np.zeros((1, n_t, n_v), dtype=float)
    for vi, name in enumerate(dyn):
        seq[0, :, vi] = vals.get(name, defaults.get(name, 0.0))
    if task == 'D3':
        # milk channels exist on days >= 0 (D0..D+3): value channel + indicator channel
        for mi, name in enumerate(milk):
            for ti, d in enumerate(days):
                if d >= 0:
                    seq[0, ti, len(dyn) + mi] = vals.get(name, defaults.get(name, 0.0))
                    seq[0, ti, len(dyn) + len(milk) + mi] = 1.0
    # static: Days_Dry blank/missing -> median + missing indicator
    raw_dd = payload.get('Days_Dry', None)
    dd_missing = raw_dd is None or str(raw_dd).strip() == ''
    dd = float(ts['days_dry_median']) if dd_missing else as_float(raw_dd, ts['days_dry_median'])
    static_map = {
        'Parity': vals.get('Parity', defaults.get('Parity', 2.0)),
        'Twinning': vals.get('Twinning', defaults.get('Twinning', 0.0)),
        'Prev_Disease_Hist': vals.get('Prev_Disease_Hist', defaults.get('Prev_Disease_Hist', 0.0)),
        'Days_Dry': dd,
        'BCS_win_last': vals.get('BCS', defaults.get('BCS', 3.25)),
        'Days_Dry_missing': 1.0 if dd_missing else 0.0,
    }
    st = np.array([[static_map.get(c, 0.0) for c in ts['static_columns']]], dtype=float)
    seq_norm = (seq - np.array(ts['seq_mean'])[None, None, :]) / np.array(ts['seq_std'])[None, None, :]
    st_norm = (st - np.array(ts['static_mean'])[None, :]) / np.array(ts['static_std'])[None, :]
    return seq_norm.astype('float32'), st_norm.astype('float32'), {'Days_Dry_used': dd, 'Days_Dry_missing': dd_missing}


def main():
    stats = json.loads(STATS_PATH.read_text(encoding='utf-8'))
    payload = json.loads(sys.stdin.read() or '{}')
    probs = {}
    meta = {}
    for task, diseases in TASKS.items():
        ts = stats['tasks'][task]
        model = build_lstm(tf, DL_PARAMS, len(ts['days']), ts['seq_shape'][1],
                       len(ts['static_columns']), 20261102, len(DIS))
        model.load_weights(str(WEIGHTS / f'final_{task}_LSTM.weights.h5'))
        seq, st, m = build_inputs(task, stats, payload)
        out = model.predict([seq, st], verbose=0)[0]
        meta[task] = m
        for j, d in enumerate(DIS):
            if d in diseases:
                p = float(out[j])
                thr = float(ts['thresholds'][d])
                probs[d] = {'probability': round(p, 6), 'threshold': round(thr, 6),
                            'above_threshold': bool(p >= thr), 'task': task}
    result = {
        'ok': True,
        'source_freeze': stats.get('source_freeze'),
        'diseases': probs,
        'meta': meta,
        'note': 'Frozen M0 LSTM weights; simplified constant-window inputs from form values; research demo only, not clinical diagnosis. P1 is retrospective actual-calving alignment.',
    }
    sys.stdout.write(json.dumps(result, ensure_ascii=False) + '\n')


if __name__ == '__main__':
    main()
