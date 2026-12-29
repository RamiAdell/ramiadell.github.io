#pragma once
// Reusable solids for product.cpp. Every shape is a parametric patch whose grid lines land
// exactly on its edges, so a rounded box needs about a hundred vertices, not a thousand.
#include "saql.hpp"

namespace shapes {
using saql::Mesh;
using saql::V;
using saql::tau;

inline double mix(double a, double b, double t) { return a + (b - a) * t; }

// Rounded rectangle outline in the XZ plane. Use nu = 4*(k+1): one step per straight edge, k per corner.
inline V outline(double u, int k, double hx, double hz, double r) {
    r = std::fmin(r, .94 * std::fmin(hx, hz));        // straight edges never vanish
    double t = u * 4;
    if (t >= 4) t -= 4;
    int q = int(t);
    double f = t - q, s = 1. / (k + 1);
    const double dx[4] = {1, 0, -1, 0}, dz[4] = {0, 1, 0, -1};
    double ax = dx[q], az = dz[q], bx = -az, bz = ax;           // outward and along-edge directions
    double reach = q % 2 ? hz : hx, half = (q % 2 ? hx : hz) - r;
    if (f < s) {
        double w = mix(-half, half, f / s);
        return {ax * reach + bx * w, 0, az * reach + bz * w};
    }
    double a = (f - s) / (1 - s) * tau / 4, c = std::cos(a), d = std::sin(a);
    return {ax * (reach - r + r * c) + bx * (half + r * d), 0, az * (reach - r + r * c) + bz * (half + r * d)};
}

struct Box {
    V at;                       // centre of the base
    double x, y, z;             // full size
    double r = .05;             // vertical corner radius
    double e = .015;            // edge bevel
    double turn = 0;            // rotation around Y, radians
    int k = 3, m = 2;           // corner and bevel steps
};

// Closed rounded box. The side has an extra row near the floor so contact shadows stay tight.
inline void box(Mesh& g, Box b) {
    const int side = 3, rows = 1 + b.m + side;
    const double hx = b.x / 2, hz = b.z / 2, c = std::cos(b.turn), s = std::sin(b.turn);
    g.patch(4 * (b.k + 1), rows, [=](double u, double v) {
        double w = v * rows, inset, y;
        if (w <= 1) { inset = mix(std::fmin(hx, hz) - .0015, b.e, w); y = b.y; }
        else if (w <= 1 + b.m) { double a = (w - 1) / b.m * tau / 4; inset = b.e * (1 - std::sin(a)); y = b.y - b.e * (1 - std::cos(a)); }
        else {
            const double at[side + 1] = {0, .55, .86, 1};
            double q = w - 1 - b.m; int i = int(std::fmin(q, side - 1));
            inset = 0; y = (b.y - b.e) * (1 - mix(at[i], at[i + 1], q - i));
        }
        V p = outline(u, b.k, hx - inset, hz - inset, std::fmax(b.r - inset, .0008));
        return V{b.at.x + p.x * c - p.z * s, b.at.y + y, b.at.z + p.x * s + p.z * c};
    });
}

// Low pedestal whose top is a fine grid, so it can carry the baked shadow of what stands on it.
inline void pedestal(Mesh& g, V at, double sx, double sz, double h, double r, int nx, int nz) {
    const double e = .012;
    g.patch(nx, nz, [=](double u, double v) {
        // Square grid pushed onto the rounded outline: keeps corners round without a separate cap.
        double x = (u * 2 - 1), z = (1 - v * 2), hx = sx / 2 - e, hz = sz / 2 - e;
        double px = x * hx, pz = z * hz, cx = hx - r, cz = hz - r;
        double ox = std::fabs(px) - cx, oz = std::fabs(pz) - cz;
        if (ox > 0 && oz > 0) {
            double d = std::sqrt(ox * ox + oz * oz), lim = std::fmax(ox, oz);
            double k = d > 0 ? lim / d : 1;
            px = std::copysign(cx + ox * k, px); pz = std::copysign(cz + oz * k, pz);
        }
        return V{at.x + px, at.y + h, at.z + pz};
    });
    const int k = 5;
    g.patch(4 * (k + 1), 3, [=](double u, double v) {
        double w = v * 3, inset = w < 1 ? e * (1 - std::sin(w * tau / 4)) : 0, y = w < 1 ? h - e * (1 - std::cos(w * tau / 4)) : (h - e) * (1 - (w - 1) / 2);
        V p = outline(u, k, sx / 2 - inset, sz / 2 - inset, r + e - inset);
        return V{at.x + p.x, at.y + y, at.z + p.z};
    });
}

// Turned solid: radius and height given as a list of profile points from top centre outward and down.
struct P2 { double r, y; };
inline void lathe(Mesh& g, V at, std::vector<P2> profile, int nu = 48) {
    const int rows = int(profile.size()) - 1;
    g.patch(nu, rows, [=](double u, double v) {
        double w = v * rows; int i = int(std::fmin(w, rows - 1)); double f = w - i, a = u * tau;
        double r = mix(profile[i].r, profile[i + 1].r, f), y = mix(profile[i].y, profile[i + 1].y, f);
        return V{at.x + r * std::cos(a), at.y + y, at.z + r * std::sin(a)};
    });
}
// Cylinder with rounded top and bottom edges.
inline void drum(Mesh& g, V at, double r, double h, double e = .02, int nu = 48, bool under = false) {
    std::vector<P2> p{{.0015, h}, {r - e, h}};
    for (int i = 1; i <= 3; i++) { double a = i / 3. * tau / 4; p.push_back({r - e + e * std::sin(a), h - e + e * std::cos(a)}); }
    p.push_back({r, h * .4});
    p.push_back({r, under ? e : h * .1});
    if (under) for (int i = 1; i <= 3; i++) { double a = i / 3. * tau / 4; p.push_back({r - e + e * std::cos(a), e - e * std::sin(a)}); }
    p.push_back({under ? .0015 : r, 0});
    lathe(g, at, p, nu);
}
inline void ring(Mesh& g, V at, double R, double r, double tiltX = 0, double tiltZ = 0, int nu = 56, int nv = 8) {
    double cx = std::cos(tiltX), sx = std::sin(tiltX), cz = std::cos(tiltZ), sz = std::sin(tiltZ);
    g.patch(nu, nv, [=](double u, double v) {
        double a = u * tau, b = -v * tau, q = R + r * std::cos(b);
        V p{q * std::cos(a), r * std::sin(b), q * std::sin(a)};
        p = {p.x, p.y * cx - p.z * sx, p.y * sx + p.z * cx};
        p = {p.x * cz - p.y * sz, p.x * sz + p.y * cz, p.z};
        return p + at;
    });
}
// Capsule lying along X. Open by a hair at both poles, where a parametric normal is undefined.
inline void capsule(Mesh& g, V at, double r, double len, int nu = 14, int nv = 8) {
    double half = std::fmax(0, len / 2 - r);
    g.patch(nu, nv + 1, [=](double u, double v) {
        double w = v * (nv + 1), a = u * tau; int cap = nv / 2;
        double b = w <= cap ? mix(.02, tau / 4, w / cap) : w <= cap + 1 ? tau / 4 : mix(tau / 4, tau / 2 - .02, (w - cap - 1) / cap);
        double x = r * std::cos(b) + (w <= cap ? half : w <= cap + 1 ? mix(half, -half, w - cap) : -half);
        return V{at.x + x, at.y + r * std::sin(b) * std::cos(a), at.z - r * std::sin(b) * std::sin(a)};
    });
}
// Toothed rotor, axis vertical.
inline void rotor(Mesh& g, V at, double r, double depth, double h, int teeth) {
    const int nu = teeth * 10, rows = 4;
    g.patch(nu, rows, [=](double u, double v) {
        double a = u * tau, tooth = .5 + .5 * std::tanh(3.2 * std::cos(a * teeth));
        double R = r - depth * (1 - tooth), w = v * rows;
        double q = w <= 1 ? mix(.05, .93, w) : w <= 2 ? mix(.93, 1, w - 1) : w <= 3 ? 1 : mix(1, .05, w - 3);
        double y = w <= 1 ? h : w <= 2 ? mix(h, h - .012, w - 1) : w <= 3 ? mix(h - .012, 0, w - 2) : 0;
        return V{at.x + R * q * std::cos(a), at.y + y, at.z + R * q * std::sin(a)};
    });
}

// ---- Paths -----------------------------------------------------------------------------------
// Polyline with rounded corners, sampled at even arc length so pulses move at constant speed.
inline std::vector<V> rounded(const std::vector<V>& p, double r, double step) {
    std::vector<V> fine{p.front()};
    for (size_t i = 1; i + 1 < p.size(); i++) {
        V a = (p[i - 1] - p[i]), b = (p[i + 1] - p[i]);
        double q = std::fmin(r, std::fmin(a.len(), b.len()) * .5);
        V s = p[i] + a.unit() * q, e = p[i] + b.unit() * q;
        for (int k = 0; k <= 12; k++) { double t = k / 12.; fine.push_back(s * ((1 - t) * (1 - t)) + p[i] * (2 * t * (1 - t)) + e * (t * t)); }
    }
    fine.push_back(p.back());
    std::vector<double> at{0};
    for (size_t i = 1; i < fine.size(); i++) at.push_back(at.back() + (fine[i] - fine[i - 1]).len());
    int n = std::max(2, int(at.back() / step));
    std::vector<V> out;
    for (int i = 0, j = 0; i <= n; i++) {
        double d = at.back() * i / n;
        while (j + 2 < int(fine.size()) && at[j + 1] < d) j++;
        double span = at[j + 1] - at[j];
        out.push_back(fine[j] + (fine[j + 1] - fine[j]) * (span > 0 ? (d - at[j]) / span : 0));
    }
    return out;
}
inline V along(const std::vector<V>& p, double t) {
    double w = std::fmin(std::fmax(t, 0), 1) * (p.size() - 1);
    int i = int(std::fmin(w, double(p.size() - 2)));
    return p[i] + (p[i + 1] - p[i]) * (w - i);
}
// Direction from a wide central difference, which keeps the ribbon smooth at the joints.
inline V heading(const std::vector<V>& p, double t) {
    double h = .6 / (p.size() - 1);
    return (along(p, t + h) - along(p, t - h)).unit();
}
// Low rounded ribbon lying on a surface. u runs across, v runs along the path.
inline void trace(Mesh& g, const std::vector<V>& p, double width, double height) {
    g.patch(6, int(p.size()) - 1, [&](double u, double v) {
        V c = along(p, v), d = heading(p, v), n = V{0, 1, 0}.cross(d).unit(), up = d.cross(n);
        double a = u * tau / 2, s = std::cos(a), q = std::sin(a);
        return c + n * (s * width / 2) + up * (std::pow(std::fmax(q, 0), .55) * height);
    });
}
// Portal: a rounded rectangular section swept along an upside-down U standing in the ZY plane.
inline void portal(Mesh& g, V at, double w, double h, double r, double thick, double depth, double e, int arc = 7) {
    std::vector<V> p;
    const double hw = w / 2 - thick / 2, H = h - thick / 2;
    p.push_back({0, 0, hw}); p.push_back({0, .12 * H, hw}); p.push_back({0, H - r, hw});
    for (int i = 1; i < arc; i++) { double a = i * tau / 4 / arc; p.push_back({0, H - r + r * std::sin(a), hw - r + r * std::cos(a)}); }
    p.push_back({0, H, hw - r}); p.push_back({0, H, -(hw - r)});
    for (int i = 1; i < arc; i++) { double a = i * tau / 4 / arc; p.push_back({0, H - r + r * std::cos(a), -(hw - r) - r * std::sin(a)}); }
    p.push_back({0, H - r, -hw}); p.push_back({0, .12 * H, -hw}); p.push_back({0, 0, -hw});
    const int k = 2;
    g.patch(4 * (k + 1), int(p.size()) - 1, [=](double u, double v) {
        V c = along(p, v), d = heading(p, v), n = V{1, 0, 0}.cross(d).unit();
        V o = outline(u, k, thick / 2, depth / 2, e);
        return at + c + n * o.x + V{o.z, 0, 0};
    });
}
// Straight stroke between two points on a flat surface, for the engraved name.
inline void stroke(Mesh& g, V a, V b, double w, double h) {
    V d = b - a;
    box(g, {(a + b) * .5, d.len() + w, h, w, w * .32, h * .4, std::atan2(d.z, d.x), 2, 1});
}
}  // namespace shapes
