import { useEffect, useState } from 'react';

export function useEnergyBrands(): string[] {
  const [brands, setBrands] = useState<string[]>([]);
  useEffect(() => {
    const controller = new AbortController();
    void import('../redbull/redbullService').then(async ({ listDrinkBrands }) => {
      if (controller.signal.aborted) return;
      const catalog = await listDrinkBrands(controller.signal);
      if (!controller.signal.aborted) setBrands(catalog);
    }).catch(() => {
      if (!controller.signal.aborted) setBrands([]);
    });
    return () => controller.abort();
  }, []);
  return brands;
}
