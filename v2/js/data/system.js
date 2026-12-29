// The model: what each component is, and the requests that can be sent through it.
// Component ids match the part prefixes in saql/product.cpp. Route ids match its paths.

export const components = {
  gateway: {
    name: 'API gateway',
    job: 'One entrance. Every request passes the same four checks before it reaches application code.',
    inside: ['TLS', 'Authentication', 'Rate limit', 'Routing'],
    note: 'Opened: four frames, one per check. A request that fails one never reaches the next.',
    fails: 'It is a single point of entry, so it runs as several instances and keeps no state of its own.',
    used: 'NGINX in front of NexMediaAI and my Banking API. NGINX Ingress on BIGRS.',
  },
  app: {
    name: 'App servers',
    job: 'Identical, stateless processes. Any of them can take the next request, which is what makes adding more of them safe.',
    inside: ['Django', 'DRF', 'FastAPI', 'Flask'],
    note: 'Opened: four blades with nothing unique in any of them.',
    fails: 'One stops answering, the health check notices, and traffic moves to the others.',
    used: 'PoultrySync, Black Cat Store and the Banking API run Django with DRF.',
  },
  pods: {
    name: 'Microservices',
    job: 'Small services. Each owns one job and the data behind it.',
    inside: ['Own code', 'Own data', 'Own deploys'],
    note: 'Opened: the data lives inside each one. Everybody else has to ask for it.',
    fails: 'Calls between services time out. Timeouts and circuit breakers keep one failure from becoming many.',
    used: 'NexMediaAI runs one Flask service per media tool.',
  },
  db: {
    name: 'PostgreSQL',
    job: 'The source of truth. When another part disagrees with it, the other part is wrong.',
    inside: ['Shared buffers', 'Write-ahead log', 'Tables and indexes'],
    note: 'Opened, top to bottom: pages cached in memory, the log every change is written to first, and the data on disk.',
    fails: 'After a crash it replays the write-ahead log. What was committed is still there.',
    used: 'Black Cat Store, NexMediaAI and the Banking API.',
  },
  cache: {
    name: 'Redis',
    job: 'Answers from memory. It is fast because it is allowed to forget.',
    inside: ['Keys', 'Values', 'Expiry times'],
    note: 'Opened: thin layers, everything within reach.',
    fails: 'Reads fall through to the database. Slower, but nothing is lost. If losing it breaks you, it was not a cache.',
    used: 'Black Cat Store, the Banking API and BIGRS.',
  },
  broker: {
    name: 'Message broker',
    job: 'Holds work until someone is free to do it.',
    inside: ['Exchange', 'Queues', 'Acknowledgments'],
    note: 'Opened: messages wait in order. Each stays until a worker confirms it is done.',
    fails: 'Durable queues survive a restart. Delivery is at least once, so a duplicate now and then is normal.',
    used: 'RabbitMQ carries the background tasks in my Banking API.',
  },
  workers: {
    name: 'Celery workers',
    job: 'Slow work happens here, after the user already has an answer.',
    inside: ['Emails', 'PDFs', 'Provider calls', 'Scheduled jobs'],
    note: 'The rotors turn only while a job is running.',
    fails: 'With late acknowledgment, a job that dies halfway goes back to the queue. So every job must be safe to run twice.',
    used: 'Banking API: PDF statements, daily interest and suspicious-activity scans.',
  },
  external: {
    name: 'External APIs',
    job: 'Stripe, Paymob, PayPal, an LLM provider. Someone else’s system.',
    inside: ['A contract', 'A timeout', 'An idempotency key'],
    note: 'This one does not open. I cannot see inside it either, so I code against the contract.',
    fails: 'Assume it will. Calls get a timeout, retries reuse an idempotency key, and a webhook may arrive twice.',
    used: 'PayPal and Paymob subscriptions in NexMediaAI, driven by webhooks.',
  },
  monitor: {
    name: 'Monitoring',
    job: 'Three signals for one question: what is the system doing right now?',
    inside: ['Metrics', 'Logs', 'Traces'],
    note: 'Metrics say that something is wrong. Traces say where. Logs say why.',
    fails: 'If it goes down with the thing it watches, you are blind. It should not share a fate with it.',
    used: 'Flower and Loguru in the Banking API, Prometheus during my ITI training.',
  },
};

// go: route ids in travel order, a leading "-" means backwards. t: trace clock at the end of the step, in ms.
// spans: [label, from, to, late?]. axis: optional [ms, percent] pairs when the scale has to bend.
export const scenarios = [
  {
    id: 'hit', label: 'Cached read', call: 'GET /products/42', status: '200 OK', total: 7,
    spans: [['API gateway', 0, 7], ['App server', 1.6, 5.8], ['Redis GET, hit', 2.4, 3.8]],
    steps: [
      { go: ['in'], at: 'gateway', t: 1, say: 'The request enters at the gateway: TLS, token, rate limit, route.' },
      { go: ['gateway-app'], at: 'app', t: 2.2, say: 'Any healthy app server can take it, because none of them keeps state.' },
      { go: ['app-cache'], at: 'cache', t: 3.4, say: 'It asks Redis for product:42 first. The key is there and has not expired.' },
      { go: ['-app-cache', '-gateway-app', '-in'], at: 'gateway', t: 7, say: 'The answer goes back. PostgreSQL never heard about this request.' },
    ],
  },
  {
    id: 'miss', label: 'Cache miss', call: 'GET /products/42', status: '200 OK', total: 31,
    spans: [['API gateway', 0, 31], ['App server', 1.6, 29.6], ['Redis GET, miss', 2.4, 3.8], ['PostgreSQL SELECT', 5, 23], ['Redis SET, 5 min', 24.4, 26]],
    steps: [
      { go: ['in', 'gateway-app'], at: 'app', t: 2.2, say: 'Same request, five minutes later. The cached copy has expired.' },
      { go: ['app-cache'], at: 'cache', t: 3.6, miss: true, say: 'Redis has no answer. A miss costs one round trip, not an error.' },
      { go: ['-app-cache', 'app-db'], at: 'db', t: 20, say: 'The app reads the row from PostgreSQL. An index keeps this a lookup, not a scan.' },
      { go: ['-app-db', 'app-cache'], at: 'cache', t: 26, say: 'It stores the row in Redis with an expiry, so the next reader pays nothing.' },
      { go: ['-app-cache', '-gateway-app', '-in'], at: 'gateway', t: 31, say: 'Slower once, then fast again. This pattern is called cache-aside.' },
    ],
  },
  {
    id: 'job', label: 'Write, then a job', call: 'POST /orders', status: '201 Created', total: 38, axis: [[0, 0], [38, 58], [640, 100]],
    spans: [['API gateway', 0, 38], ['App server', 1.6, 36.6], ['PostgreSQL COMMIT', 5, 26], ['Publish task', 29, 34], ['Worker', 60, 640, true], ['Provider API', 90, 560, true]],
    steps: [
      { go: ['in', 'gateway-app'], at: 'app', t: 4, say: 'A customer places an order. The payload is validated before anything is written.' },
      { go: ['app-db'], at: 'db', t: 25, say: 'Order and items are committed in one transaction. All of it, or none of it.' },
      { go: ['-app-db', 'app-broker'], at: 'broker', t: 34, say: 'Only after the commit is the task published. Otherwise a worker could look for a row that is not there yet.' },
      { go: ['-app-broker', '-gateway-app', '-in'], at: 'gateway', t: 38, done: true, say: 'The customer has an answer. Everything after this line happens without them waiting.' },
      { go: ['broker-worker3'], at: 'workers', t: 80, work: 3, say: 'A free worker takes the message. The broker keeps it until the worker confirms.' },
      { go: ['workers-external'], at: 'external', t: 520, work: 3, say: 'The slow part: calling a provider. It gets a timeout and an idempotency key.' },
      { go: ['-workers-external', 'workers-db'], at: 'db', t: 640, work: 3, say: 'The result is saved, then the message is acknowledged. In that order.' },
    ],
  },
  {
    id: 'hook', label: 'Payment webhook', call: 'POST /webhooks/payments', status: '200 OK', total: 22, axis: [[0, 0], [22, 58], [210, 100]],
    spans: [['API gateway', 0, 22], ['App server', 1.6, 20.6], ['Store event id', 6, 14], ['Publish task', 16, 19], ['Worker', 40, 210, true], ['Activate plan', 90, 190, true]],
    steps: [
      { go: ['external-gateway'], at: 'gateway', t: 1.4, say: 'This time the provider calls us. A subscription was paid.' },
      { go: ['gateway-app'], at: 'app', t: 5, say: 'First, the signature is checked against the raw body. Anyone can send a POST.' },
      { go: ['app-db'], at: 'db', t: 14, say: 'The event id goes into a unique column. If the same event arrives again, it stops here.' },
      { go: ['-app-db', 'app-broker'], at: 'broker', t: 19, say: 'The real work becomes a task, because providers retry when an endpoint is slow.' },
      { go: ['-app-broker', '-gateway-app', '-external-gateway'], at: 'external', t: 22, done: true, say: '200 OK, quickly. The provider is satisfied and stops retrying.' },
      { go: ['broker-worker1', 'workers-db'], at: 'db', t: 210, work: 1, say: 'A worker activates the plan. Billing state now follows the provider, not the browser.' },
    ],
  },
  {
    id: 'call', label: 'Service call', call: 'GET /quotes/42', status: '200 OK', total: 46,
    spans: [['API gateway', 0, 46], ['App server', 1.6, 44.6], ['HTTP to pricing', 5, 40], ['Pricing service', 9, 36]],
    steps: [
      { go: ['in', 'gateway-app'], at: 'app', t: 4, say: 'This answer needs a price, and prices belong to another service.' },
      { go: ['app-pods'], at: 'pods', t: 10, say: 'The app calls it over HTTP with a deadline. A slow neighbor must not hold this request forever.' },
      { go: [], at: 'pods', t: 34, open: 'pods', say: 'The pricing service reads its own data. No other service touches that store.' },
      { go: ['-app-pods'], at: 'app', t: 40, say: 'The price arrives in time. After repeated failures a circuit breaker would answer instead.' },
      { go: ['-gateway-app', '-in'], at: 'gateway', t: 46, say: 'One response, two services. The trace is how you find out which of them was slow.' },
    ],
  },
];

// Quiet background traffic for the first screen.
export const ambient = [
  ['in', 'gateway-app', 'app-cache'], ['in', 'gateway-app', 'app-db'], ['in', 'gateway-pods'], ['app-broker', 'broker-worker2', 'workers-external'],
  ['external-gateway'], ['in', 'gateway-app', 'app-broker', 'broker-worker1', 'workers-db'], ['app-pods'], ['db-monitor'], ['workers-monitor'], ['app-broker', 'broker-worker3'],
];
