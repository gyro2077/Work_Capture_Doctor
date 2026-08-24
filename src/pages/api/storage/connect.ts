import type { APIRoute } from 'astro';

export const GET: APIRoute = ({ redirect }) => redirect('/api/auth/google/start');
