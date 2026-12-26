import { useEvents } from './useEvents';

export function usePrintEvents({ beforePrint = () => {}, afterPrint = () => {} }) {
  useEvents(window, 'beforeprint', beforePrint);
  useEvents(window, 'afterprint', afterPrint);
}
