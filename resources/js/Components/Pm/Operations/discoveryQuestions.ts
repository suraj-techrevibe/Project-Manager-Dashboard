export const DISCOVERY_QUESTIONS = [
  { key: 'business_services', title: 'Business overview and services', help: 'What does the business do? Describe its services, locations, service areas and how it makes money.' },
  { key: 'customers_demand', title: 'Customers and demand', help: 'Who are the main customer types? Where do enquiries come from? Are there seasonal or demand patterns?' },
  { key: 'enquiry_workflow', title: 'Customer enquiry workflow', help: 'Describe the journey from first enquiry to follow-up, qualification and confirmed customer.' },
  { key: 'quotation_pricing', title: 'Quotation, pricing and invoicing', help: 'How are quotes calculated, approved, sent and followed up? How are invoices and payments handled?' },
  { key: 'booking_scheduling', title: 'Booking and scheduling', help: 'How are appointments, jobs, calendars, staff availability, routes and changes managed?' },
  { key: 'staff_delivery', title: 'Staff and service delivery', help: 'Who performs the work? How are jobs allocated, completed, checked and signed off?' },
  { key: 'systems_processes', title: 'Current software and manual processes', help: 'List software, spreadsheets, paper forms, messaging apps and any duplicate data entry.' },
  { key: 'customer_communication', title: 'Customer communication and support', help: 'How do customers receive confirmations, reminders, updates, feedback requests and support?' },
  { key: 'reporting_finance', title: 'Reporting and financial visibility', help: 'What reports, financial figures, KPIs, costs and performance measures do you need?' },
  { key: 'pain_points_outcomes', title: 'Main problems and desired outcomes', help: 'What takes the most time, causes errors or loses revenue? What would a successful improvement look like?' },
] as const;

export type DiscoveryAnswerKey = typeof DISCOVERY_QUESTIONS[number]['key'];
