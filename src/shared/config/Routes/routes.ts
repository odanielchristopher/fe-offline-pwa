export const routes = {
  home: '/',
  users: '/usuarios',
  companies: '/empresas',
};

export type Route = keyof typeof routes;
