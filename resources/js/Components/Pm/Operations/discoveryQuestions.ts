export const DISCOVERY_QUESTIONS = [
  { key: 'pain_points_outcomes', title: 'What is the biggest problem you want to solve?', help: 'Tell us what is difficult, takes too much time, causes mistakes or affects customers.' },
  { key: 'systems_processes', title: 'How do you manage this today?', help: 'For example: WhatsApp, phone calls, Excel, paper records or another system. Briefly describe what happens.' },
  { key: 'business_services', title: 'What would you like to manage or improve?', help: 'List the most important activities or features. For example: customers, enquiries, bookings, staff, jobs or payments.' },
  { key: 'customers_demand', title: 'What should we improve first?', help: 'If we could fix one thing first, what would make the biggest difference to your daily work?' },
] as const;

export type DiscoveryAnswerKey = typeof DISCOVERY_QUESTIONS[number]['key'];
