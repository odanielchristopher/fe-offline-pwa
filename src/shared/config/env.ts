import { z } from 'zod';

export const schema = z.object({
  VITE_API_URL: z
    .string(
      'VITE_API_URL is required and need is a string, please set it in your .env file',
    )
    .nonempty('VITE_API_URL is required, please set it in your .env file'),
});

export type Env = z.infer<typeof schema>;

export const env = schema.parse(import.meta.env);
