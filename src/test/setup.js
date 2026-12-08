import '@testing-library/jest-dom';

// Setup environment for testing
if (typeof window !== 'undefined') {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: (query) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    }),
  });

  // Mock confirm and alert
  window.confirm = window.confirm || (() => true);
  window.alert = window.alert || (() => {});
}
