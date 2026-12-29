// Precomputed lighting. Ray traces the closed scene once and stores two numbers per vertex:
// ambient occlusion, and how much of the soft key light arrives. The viewer and the still
// renderer read the same values, so live and rendered frames match.
// Input: little-endian indexed meshes. Output: two bytes per vertex, in input order.
#define SAQL_TOOL
#include "saql.hpp"
#include "light.hpp"
#include <algorithm>
#include <atomic>
#include <cstdint>
#include <thread>
#ifdef _WIN32
#include <fcntl.h>
#include <io.h>
#endif
using namespace saql;
using namespace std;

template <class T> T get() { T x; if (fread(&x, sizeof x, 1, stdin) != 1) exit(3); return x; }
struct Vert { V p, n; };
struct Tri { V a, e1, e2, lo, hi, mid; };
struct Node { V lo, hi; int left, right, first, count; };
vector<Tri> tris;
vector<Node> nodes;

V low(V a, V b) { return {min(a.x, b.x), min(a.y, b.y), min(a.z, b.z)}; }
V high(V a, V b) { return {max(a.x, b.x), max(a.y, b.y), max(a.z, b.z)}; }
double axis(V v, int k) { return k == 0 ? v.x : k == 1 ? v.y : v.z; }

int build(int first, int count) {
    Node n{{1e9, 1e9, 1e9}, {-1e9, -1e9, -1e9}, -1, -1, first, count};
    V lo = n.lo, hi = n.hi;
    for (int i = first; i < first + count; i++) {
        n.lo = low(n.lo, tris[i].lo); n.hi = high(n.hi, tris[i].hi);
        lo = low(lo, tris[i].mid); hi = high(hi, tris[i].mid);
    }
    int id = int(nodes.size());
    nodes.push_back(n);
    if (count <= 4) return id;
    V d = hi - lo;
    int k = d.x > d.y && d.x > d.z ? 0 : d.y > d.z ? 1 : 2, half = count / 2;
    nth_element(tris.begin() + first, tris.begin() + first + half, tris.begin() + first + count,
                [k](const Tri& a, const Tri& b) { return axis(a.mid, k) < axis(b.mid, k); });
    int l = build(first, half), r = build(first + half, count - half);
    nodes[id].left = l; nodes[id].right = r;
    return id;
}

// Nearest hit distance, or limit when the ray is free.
double cast(V o, V d, double limit) {
    V inv{1 / (fabs(d.x) < 1e-12 ? 1e-12 : d.x), 1 / (fabs(d.y) < 1e-12 ? 1e-12 : d.y), 1 / (fabs(d.z) < 1e-12 ? 1e-12 : d.z)};
    int stack[64], top = 0;
    stack[top++] = 0;
    while (top) {
        const Node& n = nodes[stack[--top]];
        double x0 = (n.lo.x - o.x) * inv.x, x1 = (n.hi.x - o.x) * inv.x, y0 = (n.lo.y - o.y) * inv.y, y1 = (n.hi.y - o.y) * inv.y,
               z0 = (n.lo.z - o.z) * inv.z, z1 = (n.hi.z - o.z) * inv.z;
        double t0 = max({min(x0, x1), min(y0, y1), min(z0, z1), 0.}), t1 = min({max(x0, x1), max(y0, y1), max(z0, z1), limit});
        if (t0 > t1) continue;
        if (n.left >= 0) { stack[top++] = n.left; stack[top++] = n.right; continue; }
        for (int i = n.first; i < n.first + n.count; i++) {
            const Tri& q = tris[i];
            V p = d.cross(q.e2); double det = q.e1.dot(p);
            if (fabs(det) < 1e-12) continue;
            V s = o - q.a; double u = s.dot(p) / det;
            if (u < 0 || u > 1) continue;
            V r = s.cross(q.e1); double v = d.dot(r) / det;
            if (v < 0 || u + v > 1) continue;
            double t = q.e2.dot(r) / det;
            if (t > 1e-5 && t < limit) limit = t;
        }
    }
    return limit;
}
double radical(unsigned i) { double r = 0, f = .5; for (; i; i >>= 1, f *= .5) if (i & 1) r += f; return r; }

int main() {
#ifdef _WIN32
    _setmode(_fileno(stdin), _O_BINARY); _setmode(_fileno(stdout), _O_BINARY);
#endif
    unsigned parts = get<unsigned>();
    vector<Vert> verts;
    for (unsigned k = 0; k < parts; k++) {
        unsigned solid = get<unsigned>(), n = get<unsigned>(), q = get<unsigned>();
        size_t base = verts.size();
        vector<float> raw(n * 6); vector<unsigned> idx(q);
        if (fread(raw.data(), 4, raw.size(), stdin) != raw.size() || fread(idx.data(), 4, q, stdin) != q) return 3;
        for (unsigned i = 0; i < n; i++) {
            const float* f = &raw[i * 6];
            verts.push_back({{f[0], f[1], f[2]}, V{f[3], f[4], f[5]}.unit()});
        }
        if (solid) for (unsigned i = 0; i < q; i += 3) {
            V a = verts[base + idx[i]].p, b = verts[base + idx[i + 1]].p, c = verts[base + idx[i + 2]].p;
            V lo = low(a, low(b, c)), hi = high(a, high(b, c));
            tris.push_back({a, b - a, c - a, lo, hi, (lo + hi) * .5});
        }
    }
    if (tris.empty()) return 4;
    build(0, int(tris.size()));

    constexpr int SKY = 112, SUN = 28;
    constexpr double REACH = 1.25;
    vector<uint8_t> out(verts.size() * 2);
    atomic<size_t> next{0};
    auto work = [&] {
        for (size_t start; (start = next.fetch_add(256)) < verts.size();)
            for (size_t i = start; i < min(start + 256, verts.size()); i++) {
                const Vert& w = verts[i];
                V n = w.n, t = (fabs(n.y) < .9 ? V{0, 1, 0} : V{1, 0, 0}).cross(n).unit(), b = n.cross(t);
                V o = w.p + n * .006;
                double open = 0, spin = radical(unsigned(i) * 7919u + 13u) * tau;
                for (int k = 0; k < SKY; k++) {
                    double r = sqrt((k + .5) / SKY), a = radical(k) * tau + spin;
                    V d = t * (r * cos(a)) + b * (r * sin(a)) + n * sqrt(max(0., 1 - r * r));
                    double q = cast(o, d, REACH) / REACH;
                    open += q >= 1 ? 1 : pow(q, .75);
                }
                double sun = 0;
                if (n.dot(KEY) > -.25) {
                    V kx = V{0, 1, 0}.cross(KEY).unit(), ky = KEY.cross(kx), s = w.p + n * .012 + KEY * .004;
                    for (int k = 0; k < SUN; k++) {
                        double r = .11 * sqrt((k + .5) / SUN), a = radical(k) * tau + spin;
                        if (cast(s, (KEY + kx * (r * cos(a)) + ky * (r * sin(a))).unit(), 9) >= 9) sun++;
                    }
                }
                out[i * 2] = uint8_t(lround(255 * open / SKY));
                out[i * 2 + 1] = uint8_t(lround(255 * sun / SUN));
            }
    };
    vector<thread> pool;
    for (unsigned i = 0; i < max(1u, min(8u, thread::hardware_concurrency() / 2)); i++) pool.emplace_back(work);
    for (auto& th : pool) th.join();
    return fwrite(out.data(), 1, out.size(), stdout) == out.size() ? 0 : 6;
}
