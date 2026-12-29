// The installation: a small distributed system built as one object.
//
//   entry -> API gateway -> app servers -> PostgreSQL, Redis, message broker
//                        -> microservices            broker -> workers -> external APIs
//
// Part ids are "<component>_<piece>". The page groups pieces by that prefix, so a component can be
// picked, lit, dimmed and opened as one thing. Every part's Move describes its opened state.
#include "engine/saql.hpp"
#include "engine/shapes.hpp"
using namespace shapes;
using saql::Look;
using saql::Move;
using saql::Scene;

namespace {
constexpr unsigned CERAMIC = 0xDCDCDA, SHADE = 0xA9ACB2, GRAPHITE = 0x23262C, COAL = 0x131519,
                   STEEL = 0x7C828D, ORANGE = 0xFF4810, HOT = 0xFF5A20;

const Look ceramic{CERAMIC, .46, 0}, shade{SHADE, .5, 0}, graphite{GRAPHITE, .5, .25}, coal{COAL, .62, .1},
    steel{STEEL, .3, .85}, orange{ORANGE, .42, 0};
constexpr Look glow(double strength) { return {HOT, .5, 0, strength}; }

constexpr double FLOOR = 0, PAD = .045;       // plate surface and pedestal height
constexpr double REST = FLOOR + PAD;          // where components stand

// Footprints. x runs with the request, z runs toward the viewer.
const V GATE{-3.0, REST, .9}, APP{-1.35, REST, .9}, PODS{-1.45, REST, -1.2}, DB{.78, REST, -1.12},
    CACHE{.32, REST, 1.72}, BROKER{1.02, REST, .9}, POOL{2.75, REST, .9}, MAST{2.3, REST, -1.55}, ISLAND{5.0, FLOOR, .3};

void plate(Scene& s) {
    s.mesh("plate_top", {0x1B1E24, .58, .2}, {}, [](Mesh& m) {
        m.patch(104, 66, [](double u, double v) { return V{mix(-4.0, 3.4, u), FLOOR, mix(2.45, -2.35, v)}; });
    });
    s.mesh("plate_body", {0x15171C, .4, .5}, {}, [](Mesh& m) {
        const int k = 6;
        m.patch(4 * (k + 1), 5, [=](double u, double v) {
            const double y[6] = {0, -.02, -.05, -.22, -.26, -.28}, out[6] = {0, .034, .05, .05, .03, -.02};
            double w = v * 5; int i = int(std::fmin(w, 4)); double f = w - i;
            double o = mix(out[i], out[i + 1], f);
            V p = outline(u, k, 3.7 + o, 2.4 + o, .02 + std::fmax(o, 0));
            return V{p.x - .3, mix(y[i], y[i + 1], f), p.z + .05};
        });
    });
    // Fixings and passive parts: they give the board its scale.
    s.mesh("plate_fixings", steel, {}, [](Mesh& m) {
        for (double x : {-3.83, 3.23}) for (double z : {-2.21, 2.29}) {
            drum(m, {x, FLOOR, z}, .068, .022, .01, 24);
            box(m, {{x, FLOOR + .018, z}, .085, .007, .016, .003, .002, .6, 2, 1});
        }
        box(m, {{-3.93, FLOOR, .9}, .15, .12, .44, .03, .012});
        for (int i = 0; i < 6; i++) box(m, {{-2.6 + i * .16, FLOOR, 2.02}, .034, .03, .16, .008, .004, 0, 2, 1});
        for (int i = 0; i < 4; i++) box(m, {{3.02, FLOOR, -1.78 + i * .16}, .16, .03, .034, .008, .004, 0, 2, 1});
    });
    s.mesh("plate_chips", coal, {}, [](Mesh& m) {
        box(m, {{-2.2, FLOOR, 2.02}, 1.04, .07, .12, .012, .006});
        box(m, {{-3.3, FLOOR, 1.98}, .3, .055, .3, .02, .008});
        box(m, {{-2.42, FLOOR, -.32}, .34, .055, .34, .02, .008});
        box(m, {{3.02, FLOOR, -1.54}, .12, .07, .7, .012, .006});
        box(m, {{.55, FLOOR, -.02}, .26, .055, .26, .02, .008});
    });
    // Name plate, standing proud of the front edge.
    s.mesh("plate_name", ceramic, {}, [](Mesh& m) {
        const double H = .225, W = .05, up = .022, x0 = .98, z0 = 2.27;
        struct S { double a, b, c, d; };
        const std::vector<S> R{{0, 0, 0, 1}, {0, 1, .62, 1}, {.62, 1, .62, .48}, {.62, .48, 0, .48}, {.3, .48, .66, 0}},
            A{{0, 0, .4, 1}, {.8, 0, .4, 1}, {.17, .32, .63, .32}}, Mm{{0, 0, 0, 1}, {0, 1, .45, .4}, {.45, .4, .9, 1}, {.9, 1, .9, 0}},
            I{{0, 0, 0, 1}}, D{{0, 0, 0, 1}, {0, 1, .45, 1}, {.45, 1, .72, .72}, {.72, .72, .72, .28}, {.72, .28, .45, 0}, {.45, 0, 0, 0}},
            E{{0, 0, 0, 1}, {0, 1, .6, 1}, {0, .5, .5, .5}, {0, 0, .6, 0}}, L{{0, 0, 0, 1}, {0, 0, .56, 0}};
        const std::vector<std::pair<const std::vector<S>*, double>> word{{&R, 1.02}, {&A, 1.2}, {&Mm, 1.3}, {&I, .95}, {&A, 1.2}, {&D, 1.12}, {&E, 1.0}, {&L, .9}};
        double x = x0;
        for (auto& [letter, advance] : word) {
            for (auto& q : *letter) stroke(m, {x + q.a * H, FLOOR, z0 - q.b * H}, {x + q.c * H, FLOOR, z0 - q.d * H}, W, up);
            x += advance * H;
        }
    });
}

void pads(Scene& s) {
    s.mesh("plate_pads", {0x2B2F37, .52, .3}, {}, [](Mesh& m) {
        pedestal(m, {GATE.x, FLOOR, GATE.z}, .98, 1.36, PAD, .08, 18, 24);
        pedestal(m, {APP.x, FLOOR, APP.z}, 1.2, 1.2, PAD, .08, 22, 22);
        pedestal(m, {PODS.x, FLOOR, PODS.z}, 2.1, .74, PAD, .08, 36, 13);
        pedestal(m, {DB.x, FLOOR, DB.z}, 1.36, 1.36, PAD, .3, 24, 24);
        pedestal(m, {CACHE.x, FLOOR, CACHE.z}, .98, .84, PAD, .08, 18, 15);
        pedestal(m, {BROKER.x, FLOOR, BROKER.z}, 1.72, .76, PAD, .08, 30, 13);
        pedestal(m, {POOL.x, FLOOR, POOL.z}, .84, 2.16, PAD, .08, 15, 36);
        pedestal(m, {MAST.x, FLOOR, MAST.z}, .5, .5, PAD, .12, 10, 10);
    });
}

// Four frames, one per middleware stage. Opening spreads them along the request path.
void gateway(Scene& s) {
    const char* id[4] = {"gateway_tls", "gateway_auth", "gateway_limit", "gateway_route"};
    for (int i = 0; i < 4; i++) {
        double x = GATE.x + (i - 1.5) * .165;
        s.mesh(id[i], i == 3 ? orange : ceramic, {{(i - 1.5) * .2, 0, 0}}, [=](Mesh& m) {
            portal(m, {x, REST, GATE.z}, 1.08, 1.24, .26, .17, .128, .035);
        });
    }
    // The light between the frames stays between them when they spread.
    const char* slit[3] = {"gateway_glow1", "gateway_glow2", "gateway_glow3"};
    for (int i = 0; i < 3; i++) s.mesh(slit[i], glow(1), {{(i - 1) * .2, 0, 0}}, [=](Mesh& m) {
        portal(m, {GATE.x + (i - 1) * .165, REST, GATE.z}, 1.04, 1.215, .25, .115, .03, .008, 6);
        box(m, {{GATE.x + (i - 1) * .165, REST, GATE.z}, .028, .01, .76, .012, .003, 0, 2, 1});
    });
}

// Four identical blades: any of them can take the next request.
void servers(Scene& s) {
    s.mesh("app_frame", graphite, {}, [](Mesh& m) {
        for (int i : {-1, 1}) for (int j : {-1, 1}) box(m, {{APP.x + i * .465, REST, APP.z + j * .465}, .075, 1.08, .075, .02, .01});
        box(m, {{APP.x, REST + 1.075, APP.z}, 1.02, .055, 1.02, .05, .014});
    });
    s.mesh("app_roof", coal, {}, [](Mesh& m) {
        for (int i = 0; i < 7; i++) box(m, {{APP.x - .3 + i * .1, REST + 1.128, APP.z}, .045, .012, .66, .018, .005, 0, 2, 1});
    });
    const char* blade[4] = {"app_blade1", "app_blade2", "app_blade3", "app_blade4"};
    const char* led[4] = {"app_led1", "app_led2", "app_led3", "app_led4"};
    for (int i = 0; i < 4; i++) {
        double y = REST + .05 + i * .258;
        V slide{0, 0, i % 2 ? .2 : .42};
        s.mesh(blade[i], ceramic, {slide}, [=](Mesh& m) { box(m, {{APP.x, y, APP.z}, .9, .2, .96, .045, .016}); });
        s.mesh(led[i], glow(.9), {slide}, [=](Mesh& m) {
            box(m, {{APP.x - .17, y + .085, APP.z + .481}, .4, .026, .012, .006, .002});
            box(m, {{APP.x - .451, y + .085, APP.z + .13}, .012, .026, .46, .006, .002});
        });
    }
    s.mesh("app_vents", coal, {}, [](Mesh& m) {
        for (int i = 0; i < 4; i++) box(m, {{APP.x, REST + .012 + i * .258, APP.z}, .86, .034, .9, .03, .004});
    });
}

// Three pods. Lifting a lid shows that each one keeps its own data.
void services(Scene& s) {
    const char* body[3] = {"pods_body1", "pods_body2", "pods_body3"};
    const char* lid[3] = {"pods_lid1", "pods_lid2", "pods_lid3"};
    const char* seam[3] = {"pods_seam1", "pods_seam2", "pods_seam3"};
    for (int i = 0; i < 3; i++) {
        V at{PODS.x + (i - 1) * .66, PODS.y, PODS.z};
        s.mesh(body[i], graphite, {}, [=](Mesh& m) { box(m, {at, .48, .3, .48, .09, .02, 0, 4}); });
        s.mesh(seam[i], glow(.85), {}, [=](Mesh& m) {
            box(m, {{at.x, at.y + .3, at.z}, .43, .018, .43, .07, .004});
            drum(m, {at.x, at.y + .3, at.z}, .11, .1, .02, 28);
        });
        s.mesh(lid[i], ceramic, {{0, .34 + .05 * i, 0}, at, {0, 1, 0}, .5}, [=](Mesh& m) {
            box(m, {{at.x, at.y + .32, at.z}, .48, .17, .48, .09, .024, 0, 4});
        });
    }
}

// Three platters. Opening separates memory, log and table storage.
void database(Scene& s) {
    const char* id[3] = {"db_heap", "db_wal", "db_buffers"};
    for (int i = 0; i < 3; i++) {
        double y = DB.y + .03 + i * .345;
        s.mesh(id[i], ceramic, {{0, .1 + i * .27, 0}}, [=](Mesh& m) {
            if (i < 2) return drum(m, {DB.x, y, DB.z}, .54, .29, .035, 64, true);
            // Top platter with two turned grooves.
            const double h = .29, d = .016;
            lathe(m, {DB.x, y, DB.z}, {{.0015, h}, {.2, h}, {.208, h - d}, {.226, h - d}, {.234, h}, {.385, h}, {.393, h - d}, {.411, h - d}, {.419, h},
                                      {.505, h}, {.524, h - .006}, {.536, h - .018}, {.54, h - .035}, {.54, .12}, {.54, .035}, {.53, .01}, {.505, 0}, {.0015, 0}}, 64);
        });
    }
    s.mesh("db_core", glow(.9), {}, [](Mesh& m) { drum(m, {DB.x, DB.y, DB.z}, .475, 1.0, .02, 48); });
}

// Thin hot slabs, everything within reach.
void cache(Scene& s) {
    const char* id[3] = {"cache_slab1", "cache_slab2", "cache_slab3"};
    for (int i = 0; i < 3; i++) {
        double y = CACHE.y + .025 + i * .145;
        s.mesh(id[i], orange, {{0, .05 + i * .17, 0}, CACHE, {0, 1, 0}, i * .42}, [=](Mesh& m) {
            box(m, {{CACHE.x, y, CACHE.z}, .66, .105, .56, .1, .022, 0, 4});
        });
    }
    s.mesh("cache_glow", glow(.75), {}, [](Mesh& m) { box(m, {CACHE, .58, .4, .48, .07, .01}); });
}

// Exchange block on the left, three queues of messages, outlet on the right.
void broker(Scene& s) {
    s.mesh("broker_body", graphite, {}, [](Mesh& m) {
        box(m, {BROKER, 1.5, .1, .6, .05, .014});
        box(m, {{BROKER.x - .67, BROKER.y, BROKER.z}, .26, .36, .62, .06, .02});
        box(m, {{BROKER.x + .69, BROKER.y, BROKER.z}, .2, .36, .62, .06, .02});
        for (double z : {-.285, -.097, .097, .285}) box(m, {{BROKER.x, BROKER.y + .08, BROKER.z + z}, 1.24, .13, .03, .01, .006, 0, 2, 1});
    });
    s.mesh("broker_caps", ceramic, {{0, .3, 0}}, [](Mesh& m) {
        box(m, {{BROKER.x - .67, BROKER.y + .36, BROKER.z}, .26, .06, .62, .06, .018});
        box(m, {{BROKER.x + .69, BROKER.y + .36, BROKER.z}, .2, .06, .62, .06, .018});
    });
    const char* lane[3] = {"broker_lane1", "broker_lane2", "broker_lane3"};
    for (int i = 0; i < 3; i++) s.mesh(lane[i], i == 1 ? ceramic : orange, {{.27, 0, 0}}, [=](Mesh& m) {
        for (int k = 0; k < 5; k++) capsule(m, {BROKER.x - .6 + k * .27, BROKER.y + .2, BROKER.z + (i - 1) * .19}, .066, .19);
    });
    s.mesh("broker_glow", glow(.8), {}, [](Mesh& m) {
        for (int i = 0; i < 3; i++) {
            box(m, {{BROKER.x, BROKER.y + .1, BROKER.z + (i - 1) * .19}, 1.16, .012, .05, .01, .003});
            box(m, {{BROKER.x + .791, BROKER.y + .15, BROKER.z + (i - 1) * .19}, .012, .05, .08, .01, .003});
        }
    });
}

// Rotors turn while a job is running.
void workers(Scene& s) {
    const char* body[3] = {"workers_body1", "workers_body2", "workers_body3"};
    const char* turn[3] = {"workers_rotor1", "workers_rotor2", "workers_rotor3"};
    const char* halo[3] = {"workers_glow1", "workers_glow2", "workers_glow3"};
    for (int i = 0; i < 3; i++) {
        V at{POOL.x, POOL.y, POOL.z + (i - 1) * .68};
        s.mesh(body[i], graphite, {}, [=](Mesh& m) { drum(m, at, .27, .3, .03, 44); });
        s.mesh(halo[i], glow(.85), {}, [=](Mesh& m) { drum(m, {at.x, at.y + .3, at.z}, .215, .03, .008, 40); });
        s.mesh(turn[i], ceramic, {{0, 0, 0}, at, {0, 1, 0}, saql::tau}, [=](Mesh& m) {
            rotor(m, {at.x, at.y + .34, at.z}, .255, .065, .1, 9);
            drum(m, {at.x, at.y + .44, at.z}, .09, .035, .012, 24);
        });
    }
}

// Mast with one ring per signal: metrics, logs, traces.
void monitoring(Scene& s) {
    s.mesh("monitor_mast", steel, {}, [](Mesh& m) {
        drum(m, MAST, .13, .06, .02, 32);
        drum(m, MAST, .028, 1.62, .012, 20);
    });
    const char* id[3] = {"monitor_ring1", "monitor_ring2", "monitor_ring3"};
    for (int i = 0; i < 3; i++) {
        V c{MAST.x, MAST.y + .82 + i * .27, MAST.z};
        double tilt = .3 - i * .22;
        s.mesh(id[i], i == 1 ? orange : ceramic, {{0, .03 + i * .06, 0}, c, {std::sin(tilt), std::cos(tilt), 0}, saql::tau}, [=](Mesh& m) {
            ring(m, c, .29 - i * .055, .021, .32, 0, 52, 8);
        });
    }
    s.mesh("monitor_lens", glow(1), {}, [](Mesh& m) { drum(m, {MAST.x, MAST.y + 1.6, MAST.z}, .05, .07, .03, 24); });
}

// Someone else's systems: separate ground, no visible internals, and they never open.
void external(Scene& s) {
    s.mesh("external_ground", {0x101216, .55, .3}, {}, [](Mesh& m) {
        pedestal(m, {ISLAND.x, FLOOR - .24, ISLAND.z}, 1.36, 2.05, .24, .1, 20, 28);
    });
    s.mesh("external_blocks", {0x090A0C, .2, .55}, {}, [](Mesh& m) {
        const double h[3] = {.78, 1.12, .6};
        for (int i = 0; i < 3; i++) box(m, {{ISLAND.x + .06, FLOOR, ISLAND.z + (i - 1) * .6}, .42, h[i], .42, .03, .014});
    });
    s.mesh("external_glow", glow(.7), {}, [](Mesh& m) {
        for (int i = 0; i < 3; i++) box(m, {{ISLAND.x - .152, FLOOR + .1, ISLAND.z + (i - 1) * .6}, .008, .05, .22, .003, .001, 0, 2, 1});
    });
}

// Routes on the plate. The page reads the same points to move packets, so they always line up.
void routes(Scene& s) {
    const double y = FLOOR + .006;
    struct Route { const char* id; std::vector<V> p; double w; };
    const std::vector<Route> all{
        {"in", {{-4.0, y, .9}, {-3.5, y, .9}}, .085},
        {"gateway-app", {{-2.51, y, .9}, {-1.95, y, .9}}, .085},
        {"gateway-pods", {{-3.0, y, .22}, {-3.0, y, -1.2}, {-2.5, y, -1.2}}, .07},
        {"app-pods", {{-1.45, y, .3}, {-1.45, y, -.83}}, .07},
        {"app-cache", {{-1.35, y, 1.5}, {-1.35, y, 1.86}, {-.17, y, 1.86}}, .07},
        {"app-db", {{-.75, y, .62}, {-.24, y, .62}, {-.24, y, -.86}, {.1, y, -.86}}, .07},
        {"app-broker", {{-.75, y, .98}, {.16, y, .98}}, .085},
        {"broker-worker1", {{1.88, y, .72}, {2.1, y, .72}, {2.1, y, .22}, {2.33, y, .22}}, .055},
        {"broker-worker2", {{1.88, y, .9}, {2.33, y, .9}}, .055},
        {"broker-worker3", {{1.88, y, 1.08}, {2.1, y, 1.08}, {2.1, y, 1.58}, {2.33, y, 1.58}}, .055},
        {"workers-db", {{2.75, y, -.18}, {2.75, y, -1.02}, {1.46, y, -1.02}}, .07},
        {"workers-external", {{3.17, y, .9}, {3.4, y, .9}, {3.86, y - .09, .9}, {4.32, y, .9}}, .07},
        {"external-gateway", {{4.32, y, -.3}, {3.86, y - .09, -.3}, {3.4, y, -.3}, {3.18, y, -.3}, {3.18, y, -2.08}, {-3.74, y, -2.08}, {-3.74, y, .52}, {-3.49, y, .52}}, .055},
        {"db-monitor", {{1.46, y, -1.5}, {2.05, y, -1.5}}, .03},
        {"workers-monitor", {{2.42, y, -.18}, {2.42, y, -1.3}}, .03},
    };
    for (auto& r : all) {
        auto line = rounded(r.p, .2, .062);
        s.mesh(("trace_" + std::string(r.id)).c_str(), {0x2C3038, .4, .5, .3, true}, {}, [&](Mesh& m) { trace(m, line, r.w, r.w * .3); });
        s.path(r.id, rounded(r.p, .2, .16));
    }
}
}  // namespace

void product(Scene& s) {
    plate(s);
    pads(s);
    routes(s);
    gateway(s);
    servers(s);
    services(s);
    database(s);
    cache(s);
    broker(s);
    workers(s);
    monitoring(s);
    external(s);
    s.mesh("packet", {0xFFFFFF, .4, 0, 1.6}, {}, [](Mesh& m) { capsule(m, {0, 0, 0}, .05, .15, 16, 8); });

    s.anchor("gateway", {GATE.x, 1.36, GATE.z});
    s.anchor("app", {APP.x, 1.3, APP.z});
    s.anchor("pods", {PODS.x, .62, PODS.z});
    s.anchor("db", {DB.x, 1.2, DB.z});
    s.anchor("cache", {CACHE.x, .58, CACHE.z});
    s.anchor("broker", {BROKER.x, .58, BROKER.z});
    s.anchor("workers", {POOL.x, .62, POOL.z});
    s.anchor("monitor", {MAST.x, 1.8, MAST.z});
    s.anchor("external", {ISLAND.x + .06, 1.24, ISLAND.z});
}
