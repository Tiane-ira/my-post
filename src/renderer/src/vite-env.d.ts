/// <reference types="vite/client" />

import { MypostAPI } from './bridge/tauriBridge';

declare global {
  interface Window {
    mypostAPI: MypostAPI;
  }
}
