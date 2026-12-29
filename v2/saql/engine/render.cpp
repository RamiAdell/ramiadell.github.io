// Native C++17 CPU renderer for every still on the site. Based on SAQL's render.cpp (MIT),
// with baked lighting, emissive parts, bloom, a movable camera target and lens.
// Input: little-endian scene + camera. Output: straight-alpha sRGB RGBA8.
#define SAQL_TOOL
#include "saql.hpp"
#include "light.hpp"
#include <algorithm>
#include <cstdint>
#include <thread>
#ifdef _WIN32
#include <fcntl.h>
#include <io.h>
#endif
using namespace saql;
using namespace std;

template <class T> T get() { T x; if (fread(&x, sizeof x, 1, stdin) != 1) exit(3); return x; }
float f() { return get<float>(); }
V vec3() { float a = f(), b = f(), c = f(); return {a, b, c}; }
V rotate(V v, V a, double t) { return v * cos(t) + a.cross(v) * sin(t) + a * (v.dot(a) * (1 - cos(t))); }
V linear(unsigned c) {
    auto k = [](unsigned x) { return pow((x & 255) / 255., 2.2); };
    return {k(c >> 16), k(c >> 8), k(c)};
}
struct Vert { V p, n; double ao, sun, u, v; };
struct Pulse { double head, dir, power; };
struct Part { vector<Vert> v; vector<unsigned> idx; V color; double rough, metal, emit, length; unsigned kind; vector<Pulse> pulses; };
struct Point { double x, y, w; };
struct Layer { int w, h; vector<float> px; Layer(int W, int H) : w(W), h(H), px(size_t(W) * H * 3) {} };

V sample(const Layer& a, double x, double y) {
    x = clamp(x - .5, 0., a.w - 1.); y = clamp(y - .5, 0., a.h - 1.);
    int i = min(int(x), a.w - 1), j = min(int(y), a.h - 1), I = min(i + 1, a.w - 1), J = min(j + 1, a.h - 1);
    double s = x - i, t = y - j;
    auto at = [&](int k, int l) { const float* q = &a.px[(size_t(l) * a.w + k) * 3]; return V{q[0], q[1], q[2]}; };
    return blend(blend(at(i, j), at(I, j), s), blend(at(i, J), at(I, J), s), t);
}
template <class F> void rows(int h, F work) {
    int n = int(max(1u, min(8u, thread::hardware_concurrency() / 2)));
    vector<thread> pool;
    for (int k = 0; k < n; k++) pool.emplace_back([=, &work] { work(h * k / n, h * (k + 1) / n); });
    for (auto& t : pool) t.join();
}

int main() {
#ifdef _WIN32
    _setmode(_fileno(stdin), _O_BINARY); _setmode(_fileno(stdout), _O_BINARY);
#endif
    constexpr int AA = 3;
    int outW = int(get<unsigned>()), outH = int(get<unsigned>()), W = outW * AA, H = outH * AA;
    unsigned count = get<unsigned>();
    if (outW <= 0 || outH <= 0 || outW > 4096 || outH > 4096 || count < 1 || count > 100000) return 3;
    double yaw = f(), pitch = f(), dist = f(), lens = f();
    V target = vec3();
    double shiftX = f(), shiftY = f(), exposure = f(), glowGain = f();
    unsigned solid = get<unsigned>(), paper = get<unsigned>();
    auto orbit = [&](V x) { return rotate(rotate(x, {0, 1, 0}, yaw), {1, 0, 0}, pitch); };
    auto unorbit = [&](V x) { return rotate(rotate(x, {1, 0, 0}, -pitch), {0, 1, 0}, -yaw); };
    V eye = unorbit({0, 0, dist}) + target, rim = unorbit(RIM_VIEW), kick = unorbit(KICK_VIEW);

    vector<Part> scene(count);
    for (auto& m : scene) {
        unsigned n = get<unsigned>(), q = get<unsigned>();
        m.color = linear(get<unsigned>()); m.kind = get<unsigned>();
        if (n < 3 || n > 5000000 || q % 3 || q > 30000000) return 3;
        m.rough = f(); m.metal = f(); m.emit = f(); m.length = f();
        V pivot = vec3(), travel = vec3(), axis = vec3(); double angle = f(), t = f();
        for (unsigned k = get<unsigned>(); k; k--) { double a = f(), b = f(), c = f(); m.pulses.push_back({a, b, c}); }
        m.v.resize(n); m.idx.resize(q);
        for (auto& w : m.v) { w.p = rotate(vec3() - pivot, axis, angle * t) + pivot + travel * t; w.n = rotate(vec3(), axis, angle * t); }
        for (auto& w : m.v) { w.ao = f(); w.sun = f(); w.u = f(); w.v = f(); w.ao += (1 - w.ao) * .7 * sat(t); w.sun += (1 - w.sun) * .6 * sat(t); }
        for (auto& i : m.idx) { i = get<unsigned>(); if (i >= n) return 3; }
    }

    vector<float> depth(size_t(W) * H, 0), color(size_t(W) * H * 3), glow(size_t(W) * H * 3);
    vector<uint8_t> cover(size_t(W) * H);
    auto project = [&](V p) {
        V q = orbit(p - target); double w = 1 / (dist - q.z);
        return Point{W * .5 * (1 + shiftX) + lens * .5 * H * q.x * w, H * .5 * (1 - shiftY) - lens * .5 * H * q.y * w, w};
    };
    rows(H, [&](int from, int to) {
        for (auto& m : scene) for (size_t j = 0; j < m.idx.size(); j += 3) {
            const Vert &A = m.v[m.idx[j]], &B = m.v[m.idx[j + 1]], &C = m.v[m.idx[j + 2]];
            Point a = project(A.p), b = project(B.p), c = project(C.p);
            if (a.w <= 0 || b.w <= 0 || c.w <= 0) continue;
            double bx = b.x - a.x, by = b.y - a.y, cx = c.x - a.x, cy = c.y - a.y, det = bx * cy - by * cx;
            if (fabs(det) < 1e-10) continue;
            int x0 = max(0, int(floor(min({a.x, b.x, c.x})))), x1 = min(W - 1, int(ceil(max({a.x, b.x, c.x}))));
            int y0 = max(from, int(floor(min({a.y, b.y, c.y})))), y1 = min(to - 1, int(ceil(max({a.y, b.y, c.y}))));
            for (int y = y0; y <= y1; y++) for (int x = x0; x <= x1; x++) {
                double dx = x + .5 - a.x, dy = y + .5 - a.y, v = (dx * cy - dy * cx) / det, w = (bx * dy - by * dx) / det, u = 1 - v - w;
                if (u < -1e-8 || v < -1e-8 || w < -1e-8) continue;
                u *= a.w; v *= b.w; w *= c.w;
                double z = u + v + w; size_t i = size_t(y) * W + x;
                if (z <= depth[i]) continue;
                depth[i] = float(z); u /= z; v /= z; w /= z;
                auto lerp = [&](auto pick) { return pick(A) * u + pick(B) * v + pick(C) * w; };
                V p = lerp([](const Vert& q) { return q.p; }), n = lerp([](const Vert& q) { return q.n; });
                V see = (eye - p).unit();
                n = n.dot(n) < 1e-16 ? A.n : n.unit();
                if (n.dot(see) < 0) n = n * -1;
                double ao = lerp([](const Vert& q) { return q.ao; }), sun = lerp([](const Vert& q) { return q.sun; });
                V albedo = m.color, light{0, 0, 0};
                if (m.kind == 2) albedo = albedo * (1 + 1.5 * engraved(p.x, p.z, 1.6 / z / (lens * .5 * outH)));
                V base = studio(albedo, m.rough, m.metal, n, see, ao, sun, rim, kick) * exposure;
                if (m.kind == 1) {
                    double uu = lerp([](const Vert& q) { return q.u; }), vv = lerp([](const Vert& q) { return q.v; });
                    double core = step3(.4, .78, 1 - fabs(uu * 2 - 1)), power = m.emit;
                    for (auto& k : m.pulses) power += k.power * pulse(vv, k.head, k.dir, m.length);
                    light = linear(0xFF5A20) * (core * power);
                } else if (m.emit > 0) { light = m.color * m.emit * (.82 + .18 * n.dot(see)); base = base * .12; }
                double hot = max({light.x, light.y, light.z});
                light = blend(light, V{hot, hot, hot}, .5 * step3(.9, 2.2, hot));
                V c0 = tone(base + light);
                float *o = &color[i * 3], *g = &glow[i * 3];
                o[0] = float(c0.x); o[1] = float(c0.y); o[2] = float(c0.z);
                g[0] = float(min(light.x, 1.)); g[1] = float(min(light.y, 1.)); g[2] = float(min(light.z, 1.));
                cover[i] = 1;
            }
        }
    });

    // Bloom: repeated halving, then a tent filter back up. viewer.js does the same on the GPU.
    vector<Layer> chain;
    chain.emplace_back(outW, outH);
    rows(outH, [&](int from, int to) {
        for (int y = from; y < to; y++) for (int x = 0; x < outW; x++) for (int k = 0; k < 3; k++) {
            double s = 0;
            for (int j = 0; j < AA; j++) for (int i = 0; i < AA; i++) s += glow[(size_t(y * AA + j) * W + x * AA + i) * 3 + k];
            chain[0].px[(size_t(y) * outW + x) * 3 + k] = float(s / (AA * AA));
        }
    });
    const int levels = max(3, int(lround(log2(outH / 14.))));
    for (int l = 1; l <= levels; l++) {
        const Layer& a = chain.back(); Layer b(max(1, a.w / 2), max(1, a.h / 2));
        for (int y = 0; y < b.h; y++) for (int x = 0; x < b.w; x++) {
            double cx = (x + .5) * a.w / b.w, cy = (y + .5) * a.h / b.h;
            V s = sample(a, cx, cy) * 4 + sample(a, cx - 1, cy - 1) + sample(a, cx + 1, cy - 1) + sample(a, cx - 1, cy + 1) + sample(a, cx + 1, cy + 1);
            float* o = &b.px[(size_t(y) * b.w + x) * 3]; o[0] = float(s.x / 8); o[1] = float(s.y / 8); o[2] = float(s.z / 8);
        }
        chain.push_back(std::move(b));
    }
    for (int l = levels - 1; l >= 1; l--) {
        const Layer& a = chain[l + 1]; Layer& b = chain[l];
        for (int y = 0; y < b.h; y++) for (int x = 0; x < b.w; x++) {
            double cx = (x + .5) * a.w / b.w, cy = (y + .5) * a.h / b.h; V s{0, 0, 0};
            for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) s = s + sample(a, cx + i, cy + j) * ((2 - abs(i)) * (2 - abs(j)) / 16.);
            float* o = &b.px[(size_t(y) * b.w + x) * 3]; o[0] += float(s.x * .92); o[1] += float(s.y * .92); o[2] += float(s.z * .92);
        }
    }

    auto encode = [](double c) { return pow(sat(c), 1 / 2.2); };
    V sheet{(paper >> 16 & 255) / 255., (paper >> 8 & 255) / 255., (paper & 255) / 255.};
    vector<uint8_t> row(size_t(outW) * 4);
    long seen = 0;
    for (int y = 0; y < outH; y++) {
        for (int x = 0; x < outW; x++) {
            V c{0, 0, 0}; double a = 0;
            for (int j = 0; j < AA; j++) for (int i = 0; i < AA; i++) {
                size_t k = size_t(y * AA + j) * W + x * AA + i;
                c = c + V{encode(color[k * 3]), encode(color[k * 3 + 1]), encode(color[k * 3 + 2])}; a += cover[k];
            }
            c = c * (1. / (AA * AA)); a /= AA * AA; if (a) seen++;
            V g = sample(chain[1], (x + .5) * chain[1].w / outW, (y + .5) * chain[1].h / outH) * (glowGain * .2);
            V s{pow(pow(c.x, 2.2) + g.x, 1 / 2.2), pow(pow(c.y, 2.2) + g.y, 1 / 2.2), pow(pow(c.z, 2.2) + g.z, 1 / 2.2)};
            uint8_t* o = &row[size_t(x) * 4];
            if (solid) { s = s + sheet * (1 - a); a = 1; }
            else { a = sat(max({a, s.x, s.y, s.z})); if (a > 0) s = s * (1 / a); }
            o[0] = uint8_t(lround(255 * sat(s.x))); o[1] = uint8_t(lround(255 * sat(s.y))); o[2] = uint8_t(lround(255 * sat(s.z)));
            o[3] = uint8_t(lround(255 * a));
        }
        if (fwrite(row.data(), 1, row.size(), stdout) != row.size()) return 6;
    }
    return seen ? 0 : 5;
}
