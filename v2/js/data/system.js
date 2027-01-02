// The model: what each component is, and the requests that can be sent through it.
// Component ids match the part prefixes in saql/product.cpp. Route ids match its paths.

export const components = {
  gateway: { name: 'API gateway', job: 'One entrance: TLS, authentication, rate limits, routing.', used: 'NGINX in front of NexMediaAI and my Banking API. NGINX Ingress on BIGRS.' },
  app: { name: 'App servers', job: 'Identical and stateless, so any of them can take the next request.', used: 'PoultrySync, Black Cat Store and the Banking API run Django with DRF.' },
  pods: { name: 'Microservices', job: 'Small services. Each owns one job and the data behind it.', used: 'NexMediaAI runs one Flask service per media tool.' },
  db: { name: 'PostgreSQL', job: 'The source of truth.', used: 'Black Cat Store, NexMediaAI and the Banking API.' },
  cache: { name: 'Redis', job: 'Answers from memory, and is allowed to forget.', used: 'Black Cat Store, the Banking API and BIGRS.' },
  broker: { name: 'Message broker', job: 'Holds work until someone is free to do it.', used: 'RabbitMQ carries the background tasks in my Banking API.' },
  workers: { name: 'Celery workers', job: 'Slow work happens here, after the user already has an answer.', used: 'PDF statements, photo uploads and activity scans in my Banking API.' },
  external: { name: 'External APIs', job: 'Payment and AI providers. Someone else’s system, so it stays closed.', used: 'PayPal and Paymob subscriptions in NexMediaAI, driven by webhooks.' },
  monitor: { name: 'Monitoring', job: 'Metrics, logs and traces: what is the system doing right now?', used: 'Flower and Loguru in the Banking API, Prometheus during my ITI training.' },
};

// go: route ids in travel order, a leading "-" means backwards. t: trace clock at the end of the step, in ms.
// spans: [label, from, to, late?]. axis: optional [ms, percent] pairs when the scale has to bend.
export const scenarios = [
  {
    id: 'hit', label: 'Cached read', call: 'GET /products/42', status: '200 OK', total: 7,
    spans: [['API gateway', 0, 7], ['App server', 1.6, 5.8], ['Redis GET, hit', 2.4, 3.8]],
    steps: [
      { go: ['in'], at: 'gateway', t: 1, say: 'The request enters at the gateway.' },
      { go: ['gateway-app'], at: 'app', t: 2.2, say: 'Any healthy app server can take it.' },
      { go: ['app-cache'], at: 'cache', t: 3.4, say: 'Redis already has the product.' },
      { go: ['-app-cache', '-gateway-app', '-in'], at: 'gateway', t: 7, say: 'Answered. PostgreSQL never heard about it.' },
    ],
  },
  {
    id: 'job', label: 'Write, then a job', call: 'POST /orders', status: '201 Created', total: 38, axis: [[0, 0], [38, 58], [640, 100]],
    spans: [['API gateway', 0, 38], ['App server', 1.6, 36.6], ['PostgreSQL COMMIT', 5, 26], ['Publish task', 29, 34], ['Worker', 60, 640, true], ['Provider API', 90, 560, true]],
    steps: [
      { go: ['in', 'gateway-app'], at: 'app', t: 4, say: 'A customer places an order.' },
      { go: ['app-db'], at: 'db', t: 25, say: 'Order and items are committed in one transaction.' },
      { go: ['-app-db', 'app-broker'], at: 'broker', t: 34, say: 'Only then is the follow-up task published.' },
      { go: ['-app-broker', '-gateway-app', '-in'], at: 'gateway', t: 38, done: true, say: 'The customer has an answer. The rest happens without them waiting.' },
      { go: ['broker-worker3'], at: 'workers', t: 80, work: 3, say: 'A free worker takes the task.' },
      { go: ['workers-external'], at: 'external', t: 520, work: 3, say: 'It calls the provider, with a timeout and an idempotency key.' },
      { go: ['-workers-external', 'workers-db'], at: 'db', t: 640, work: 3, say: 'The result is saved, then the task is acknowledged.' },
    ],
  },
  {
    id: 'hook', label: 'Payment webhook', call: 'POST /webhooks/payments', status: '200 OK', total: 22, axis: [[0, 0], [22, 58], [210, 100]],
    spans: [['API gateway', 0, 22], ['App server', 1.6, 20.6], ['Store event id', 6, 14], ['Publish task', 16, 19], ['Worker', 40, 210, true], ['Activate plan', 90, 190, true]],
    steps: [
      { go: ['external-gateway'], at: 'gateway', t: 1.4, say: 'The provider calls us: a subscription was paid.' },
      { go: ['gateway-app'], at: 'app', t: 5, say: 'The signature is checked first.' },
      { go: ['app-db'], at: 'db', t: 14, say: 'The event is stored once. A duplicate stops here.' },
      { go: ['-app-db', 'app-broker'], at: 'broker', t: 19, say: 'The real work becomes a task.' },
      { go: ['-app-broker', '-gateway-app', '-external-gateway'], at: 'external', t: 22, done: true, say: '200 OK, before the provider loses patience.' },
      { go: ['broker-worker1', 'workers-db'], at: 'db', t: 210, work: 1, say: 'A worker activates the plan.' },
    ],
  },
];

// Quiet background traffic for the first screen.
export const ambient = [
  ['in', 'gateway-app', 'app-cache'], ['in', 'gateway-app', 'app-db'], ['in', 'gateway-pods'], ['app-broker', 'broker-worker2', 'workers-external'],
  ['external-gateway'], ['in', 'gateway-app', 'app-broker', 'broker-worker1', 'workers-db'], ['app-pods'], ['db-monitor'], ['workers-monitor'], ['app-broker', 'broker-worker3'],
];
