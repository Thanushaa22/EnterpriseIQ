import axios, { AxiosError } from 'axios';

/**
 * Auth tokens are strictly held in JS memory (never localStorage/sessionStorage)
 * to minimize exposure across browser storage boundaries.
 */
let inMemoryAccessToken: string | null = null;

export function setAccessToken(token: string | null): void {
  inMemoryAccessToken = token;
}

export function getAccessToken(): string | null {
  return inMemoryAccessToken;
}

export const apiClient = axios.create({
  baseURL: '/api',
  timeout: 15_000,
  headers: {
    'Content-Type': 'application/json',
    'X-Requested-With': 'EnterpriseIQ',
  },
});

apiClient.interceptors.request.use((config) => {
  if (inMemoryAccessToken) {
    config.headers.Authorization = `Bearer ${inMemoryAccessToken}`;
  }
  return config;
});

export interface ApiErrorEnvelope {
  error?: {
    code?: string;
    message?: string;
    requestId?: string;
  };
}

export function extractApiErrorMessage(err: unknown): string {
  if (axios.isAxiosError(err)) {
    const axiosErr = err as AxiosError<ApiErrorEnvelope>;
    const serverMessage = axiosErr.response?.data?.error?.message;
    if (serverMessage) return serverMessage;
    if (axiosErr.code === 'ECONNABORTED') return 'The request timed out. Please retry.';
    return axiosErr.message || 'Unable to communicate with the server.';
  }
  if (err instanceof Error) {
    return err.message;
  }
  return 'An unexpected error occurred.';
}
