# -*- coding: utf-8 -*-
"""Minimal standalone LSTM architecture matching the frozen M0 final weights."""
def build_lstm(tf, dp, n_t, n_v, n_s, seed, n_out):
    tf.keras.utils.set_random_seed(seed)
    L = tf.keras.layers
    seq_in = tf.keras.Input(shape=(n_t, n_v), name="seq")
    h = L.LSTM(dp["lstm_units"], name="lstm")(seq_in)
    st_in = tf.keras.Input(shape=(n_s,), name="static")
    s = L.Dense(dp["static_hidden"], activation="relu")(st_in)
    z = L.Concatenate()([h, s])
    z = L.Dense(dp["head_hidden"], activation="relu")(z)
    z = L.Dropout(dp["dropout"])(z)
    out = L.Dense(n_out, activation="sigmoid", name="disease_heads")(z)
    return tf.keras.Model([seq_in, st_in], out)
