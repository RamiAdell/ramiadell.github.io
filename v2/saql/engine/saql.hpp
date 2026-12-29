#pragma once
// SAQL geometry core, C++17. Upstream: github.com/Pythonation/saql-3d-stores (MIT).
// A scene is a set of indexed parametric patches. Normal = dP/du cross dP/dv, pointing outward.
//
// Extended for this project:
//   Scene::mesh    several patches merged into one part, so a component costs one draw call
//   Look.emit      emissive strength, read by render.cpp and viewer.js
//   Look.flow      keeps (u,v) per vertex, so light pulses can travel along a trace
//   Scene::path    named polylines, the single source for both geometry and packet motion
//   Scene::anchor  named points for labels and camera targets
#include <cstdio>
#include <cstdlib>
#include <cmath>
#include <string>
#include <vector>

namespace saql {
constexpr double tau = 6.283185307179586;

inline const char*& building() { static const char* id = "?"; return id; }

struct V {
    double x, y, z;
    V operator+(V b) const { return {x + b.x, y + b.y, z + b.z}; }
    V operator-(V b) const { return {x - b.x, y - b.y, z - b.z}; }
    V operator*(double k) const { return {x * k, y * k, z * k}; }
    double dot(V b) const { return x * b.x + y * b.y + z * b.z; }
    V cross(V b) const { return {y * b.z - z * b.y, z * b.x - x * b.z, x * b.y - y * b.x}; }
    double len() const { return std::sqrt(x * x + y * y + z * z); }
    V unit() const {
        double n = len();
        if (!(n > 0)) {
            std::fprintf(stderr, "Degenerate patch or zero axis in part %s. Check derivatives and poles.\n", building());
            std::exit(2);
        }
        return *this * (1 / n);
    }
};

// color is sRGB. Roughness and metalness range from 0 to 1.
struct Look { unsigned color; double rough, metal, emit = 0; bool flow = false; };
// Progress t turns the part by angle*t around axis at pivot, then shifts it by travel*t.
struct Move { V travel{0, 0, 0}; V pivot{0, 0, 0}; V axis{0, 1, 0}; double angle = 0; };

struct Mesh {
    std::vector<double> vertices, uv;
    std::vector<int> indices, grids;
    template <class Surface> void patch(int nu, int nv, Surface P) {
        if (nu < 1 || nv < 1 || nu > 1024 || nv > 1024) std::exit(2);
        constexpr double h = 1e-5;
        const int base = int(vertices.size() / 6);
        auto cross = [&](double u, double v) {
            V du = P(std::fmin(1., u + h), v) - P(std::fmax(0., u - h), v);
            V dv = P(u, std::fmin(1., v + h)) - P(u, std::fmax(0., v - h));
            return du.cross(dv);
        };
        for (int j = 0; j <= nv; j++) for (int i = 0; i <= nu; i++) {
            double u = double(i) / nu, v = double(j) / nv;
            V p = P(u, v), n = cross(u, v);
            // Both directions can turn parallel at a rounded corner. Read the normal just inside it.
            if (n.len() < 1e-15) n = cross(u + (.5 - u) * .004, v + (.5 - v) * .004);
            n = n.unit();
            for (double k : {p.x, p.y, p.z, n.x, n.y, n.z}) vertices.push_back(k);
            uv.push_back(u); uv.push_back(v);
        }
        for (int j = 0; j < nv; j++) for (int i = 0; i < nu; i++) {
            int a = base + j * (nu + 1) + i, b = a + nu + 1;
            for (int k : {a, a + 1, b, b, a + 1, b + 1}) indices.push_back(k);
        }
        grids.push_back(nu); grids.push_back(nv);
    }
};

inline void put(V p) { std::printf("[%.7g,%.7g,%.7g]", p.x, p.y, p.z); }
template <class T> void list(const std::vector<T>& a, const char* format) {
    std::putchar('[');
    for (size_t i = 0; i < a.size(); i++) { if (i) std::putchar(','); std::printf(format, a[i]); }
    std::putchar(']');
}

struct Scene {
    int count = 0;
    std::vector<std::pair<std::string, std::vector<V>>> paths;
    std::vector<std::pair<std::string, V>> anchors;

    template <class Build> void mesh(const char* id, Look k, Move m, Build build) {
        building() = id;
        Mesh g;
        build(g);
        if (count++) std::putchar(',');
        std::printf("{\"id\":\"%s\",\"color\":%u,\"rough\":%.5g,\"metal\":%.5g,\"emit\":%.5g,\"flow\":%s,\"pivot\":",
                    id, k.color, k.rough, k.metal, k.emit, k.flow ? "true" : "false");
        put(m.pivot); std::printf(",\"travel\":"); put(m.travel);
        std::printf(",\"axis\":"); put(m.axis.unit());
        std::printf(",\"angle\":%.7g,\"vertices\":", m.angle);
        list(g.vertices, "%.7g");
        std::printf(",\"indices\":"); list(g.indices, "%d");
        std::printf(",\"grids\":"); list(g.grids, "%d");
        std::printf(",\"uv\":"); list(g.uv, "%.5g");
        std::putchar('}');
    }
    // Upstream single-patch form.
    template <class Surface> void patch(const char* id, int nu, int nv, unsigned color, double rough, double metal,
                                        V pivot, V travel, V axis, double angle, Surface P) {
        mesh(id, {color, rough, metal}, {travel, pivot, axis, angle}, [&](Mesh& m) { m.patch(nu, nv, P); });
    }
    void path(const char* id, std::vector<V> points) { paths.push_back({id, points}); }
    void anchor(const char* id, V point) { anchors.push_back({id, point}); }
    void finish() {
        std::printf("],\"paths\":{");
        for (size_t i = 0; i < paths.size(); i++) {
            std::printf("%s\"%s\":[", i ? "," : "", paths[i].first.c_str());
            for (size_t j = 0; j < paths[i].second.size(); j++) { if (j) std::putchar(','); put(paths[i].second[j]); }
            std::putchar(']');
        }
        std::printf("},\"anchors\":{");
        for (size_t i = 0; i < anchors.size(); i++) {
            std::printf("%s\"%s\":", i ? "," : "", anchors[i].first.c_str());
            put(anchors[i].second);
        }
        std::puts("}}");
    }
};
}  // namespace saql

#ifndef SAQL_TOOL
void product(saql::Scene&);
int main() {
    saql::Scene scene;
    std::printf("{\"version\":1,\"parts\":[");
    product(scene);
    scene.finish();
    return scene.count ? 0 : 1;
}
#endif
