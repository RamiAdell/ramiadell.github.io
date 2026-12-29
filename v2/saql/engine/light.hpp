#pragma once
// Studio lighting. viewer.js carries the same formula in GLSL: change both together.
#include "saql.hpp"
#include <algorithm>
namespace saql {
const V KEY = V{-.85, 1.15, .3}.unit();          // wide softbox, fixed to the installation
const V RIM_VIEW = V{.72, .42, -.62}.unit();     // edge lights, fixed to the camera
const V KICK_VIEW = V{-.86, .12, -.5}.unit();

inline double sat(double x) { return std::clamp(x, 0., 1.); }
inline double step3(double a, double b, double x) { double t = sat((x - a) / (b - a)); return t * t * (3 - 2 * t); }
inline V mul(V a, V b) { return {a.x * b.x, a.y * b.y, a.z * b.z}; }
inline V blend(V a, V b, double t) { return a * (1 - t) + b * t; }

inline V studio(V albedo, double rough, double metal, V n, V v, double ao, double sun, V rim, V kick) {
    double nv = sat(n.dot(v)), key = sat((n.dot(KEY) + .1) / 1.1) * sun;
    V ambient = blend(V{.060, .055, .058}, V{.25, .285, .345}, n.y * .5 + .5) * (ao * ao * .35 + ao * .65);
    V diffuse = mul(albedo, ambient + V{.98, .95, .90} * key) * (1 - metal);
    V r = n * (2 * n.dot(v)) - v;
    double box = std::pow(sat(r.dot(KEY)), 70 - 62 * rough) * sun;
    double strip = std::pow(sat(r.dot(rim)), 38 - 32 * rough);
    double ceiling = step3(-.15, 1, r.y);
    V env = V{.05, .055, .065} + V{.26, .30, .36} * (ceiling * ceiling) + V{1, .97, .92} * (box * (3.4 - 2.6 * rough)) + V{.75, .86, 1.} * (strip * 1.1);
    V f0 = blend(V{.04, .04, .04}, albedo, metal);
    V f = f0 + (V{1, 1, 1} - f0) * (std::pow(1 - nv, 5) * (1 - .6 * rough));
    V c = diffuse + mul(f, env) * (.3 + .7 * ao);
    c = c + V{.42, .50, .62} * (std::pow(1 - nv, 3) * sat(n.dot(rim) + .15) * ao * .55);
    c = c + V{1., .16, .03} * (std::pow(1 - nv, 2.4) * sat(n.dot(kick) + .1) * ao * .22);
    return c;
}
// Soft shoulder that keeps orange orange instead of drifting to yellow.
inline V tone(V c) {
    double m = std::max({c.x, c.y, c.z, 1e-6}), k = m < .55 ? 1 : (.55 + .45 * (1 - std::exp(-(m - .55) / .45))) / m;
    return c * k;
}
// Fine engraved grid of the base plate: 0.2 minor, 1.0 major.
inline double engraved(double x, double z, double soft) {
    auto line = [soft](double q, double pitch, double w) {
        double d = std::fabs(q / pitch - std::floor(q / pitch + .5)) * pitch;
        return 1 - step3(w, w + soft, d);
    };
    return std::max(std::max(line(x, .2, .0022), line(z, .2, .0022)) * .42, std::max(line(x, 1, .004), line(z, 1, .004)));
}
// Light travelling along a trace. head and v run 0..1, length is in scene units.
inline double pulse(double v, double head, double dir, double length) {
    double d = (head - v) * dir * length;
    return d >= 0 ? std::exp(-d * 2.6) : std::exp(d * 26);
}
}  // namespace saql
