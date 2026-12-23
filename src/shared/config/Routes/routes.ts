export const routes = {
  home: '/',
  users: '/usuarios',
  companies: '/empresas',
  inspections: '/vistorias',
  inspection: '/vistorias/:uid',
};

export type Route = keyof typeof routes;
