// Every tool, and where it was used. Nothing is listed without a place.

/** id: [name, kind, link] */
export const places = {
  capgemini: ['Capgemini', 'Work, since October 2026', '#e-capgemini'],
  poultrysync: ['PoultrySync', 'Work, 2026', '#poultrysync'],
  blackcat: ['Black Cat Store', 'Live product', '#blackcat'],
  nexmedia: ['NexMediaAI', 'Live product', '#nexmedia'],
  banking: ['Banking API', 'Open source', '#banking'],
  bigrs: ['BIGRS', 'Team project, open source', '#bigrs'],
  freelance: ['Freelance work', '2024 to 2026', '#e-freelance'],
  iti: ['ITI internship', '2025', '#e-iti'],
  tripey: ['Tripey', 'Graduation project', '#e-aou'],
  certs: ['Certificates', 'AWS, Kubernetes, Red Hat', '#e-certs'],
};

/** [category, [[tool, places], ...]] */
export const categories = [
  ['Backend', [
    ['Python', 'capgemini poultrysync blackcat nexmedia banking tripey'],
    ['Django', 'capgemini poultrysync blackcat nexmedia banking'],
    ['Django REST Framework', 'poultrysync blackcat banking'],
    ['FastAPI', 'capgemini'],
    ['Flask', 'capgemini nexmedia tripey'],
    ['JWT and access control', 'blackcat banking'],
  ]],
  ['Databases', [
    ['PostgreSQL', 'blackcat nexmedia banking freelance'],
    ['MySQL', 'poultrysync bigrs'],
    ['Redis', 'blackcat banking bigrs freelance'],
  ]],
  ['Distributed systems', [
    ['Microservices', 'capgemini nexmedia tripey freelance'],
    ['Celery', 'blackcat banking freelance'],
    ['RabbitMQ', 'banking'],
    ['Webhooks', 'nexmedia'],
    ['Circuit breakers', 'nexmedia'],
  ]],
  ['Infrastructure', [
    ['Docker', 'poultrysync blackcat nexmedia banking bigrs freelance iti'],
    ['Kubernetes', 'bigrs iti certs'],
    ['NGINX', 'nexmedia banking bigrs iti'],
    ['Linux', 'iti certs'],
  ]],
  ['Cloud and DevOps', [
    ['AWS', 'capgemini bigrs iti certs'],
    ['Terraform', 'bigrs iti'],
    ['Jenkins', 'bigrs iti'],
    ['Argo CD', 'bigrs iti'],
    ['Ansible', 'iti'],
  ]],
  ['AI engineering', [
    ['LLM integration', 'capgemini'],
    ['RAG pipelines', 'capgemini'],
    ['AI services', 'capgemini nexmedia'],
  ]],
  ['Integrations', [
    ['PayPal', 'nexmedia freelance'],
    ['Paymob', 'nexmedia freelance'],
    ['Stripe', 'freelance'],
    ['Third-party APIs', 'capgemini'],
  ]],
];
