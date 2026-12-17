"""Onda. Periodic slope tables of two independent wind-wave bands.

A stratified random sea with deep-water gravity waves. Distinct directional
lobes keep the small wind ripples from sliding in step with the swell. There
is no RGB in the file. The four channels are dH/dx and dH/dz per band.
"""
import struct
from pathlib import Path
import numpy as np

dim = 512
rng = np.random.default_rng(5963)

def slopes(period_m, dominant_m, angle, spread):
    freq = np.fft.fftfreq(dim, period_m/dim) * (2*np.pi)
    kx, kz = np.meshgrid(freq, freq)
    k = np.hypot(kx, kz)
    k[0, 0] = 1.e-6
    peak = 2*np.pi/dominant_m
    alignment = (np.cos(angle)*kx+np.sin(angle)*kz)/k
    envelope = np.exp(-(peak/k)**2-(k/(.62*np.pi*dim/period_m))**4)
    directional = .051+.949*np.abs(alignment)**spread
    # Long gravity waves carry most of the height, but shortening the
    # wavelength exposes a wider range of capillary detail in the slopes.
    energy = directional*envelope / k**4.236
    energy[0, 0] = 0.
    h = np.fft.fft2(rng.standard_normal((dim, dim))) * np.sqrt(energy)
    normals = np.stack([np.fft.ifft2(h*(-1j)*axis).real for axis in (kx, kz)], axis=-1)
    scale = np.sqrt(np.mean(np.sum(normals**2, axis=-1)))
    normals /= scale
    print('span',period_m,'rms',normals.std(axis=(0,1)), 'ranges',normals.min(),normals.max())
    return normals

def write():
    gravity = slopes(48., 3.42, 1.152, 7.3)
    chop = slopes(13., .619, 1.993, 3.81)
    data = np.concatenate((gravity, chop), axis=-1)
    packed = np.clip(np.round(data*42.5+127.5), 0, 255).astype('u1')
    header = struct.pack('<4sHH',b'OND1',dim,dim)
    target = Path(__file__).resolve().parents[1]/'public'/'surface'/'onda.bin'
    target.write_bytes(header+packed.tobytes())
    print(target.name, target.stat().st_size)

if __name__ == '__main__':
    write()
