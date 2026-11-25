import axios from 'axios';
import { io } from 'socket.io-client';

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:4000/api';
export const api = axios.create({ baseURL: API_URL, timeout: 12000 });
api.interceptors.request.use((config) => {
  const token = localStorage.getItem('sunshare-token');
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});
export const socket = io(API_URL.replace(/\/api$/, ''), { autoConnect: false, transports: ['websocket'] });
export const dataOf = (response) => response.data?.data;
export const messageOf = (error) => error.response?.data?.message || 'Could not reach the Sunshare API. Check that the backend and MongoDB are running.';
