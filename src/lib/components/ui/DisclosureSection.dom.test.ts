// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import { mount, tick, unmount } from 'svelte';
import DisclosureSection from './DisclosureSection.svelte';

const mounted: Array<ReturnType<typeof mount>> = [];

afterEach(async () => {
  await Promise.all(mounted.splice(0).map((component) => unmount(component)));
  window.localStorage.clear();
  document.body.replaceChildren();
});

function renderDisclosure(props: {
  id: string;
  title: string;
  summary: string;
  tier?: 'more' | 'advanced';
  defaultOpen?: boolean;
  description?: string;
}) {
  const component = mount(DisclosureSection, { target: document.body, props });
  mounted.push(component);
  return component;
}

describe('DisclosureSection isolated DOM behavior', () => {
  it('uses an explicit saved preference before the advanced-mode default', async () => {
    window.localStorage.setItem('maxer-interface-preferences-v1', JSON.stringify({ mode: 'advanced' }));
    window.localStorage.setItem('maxer-disclosure-v1:network-settings', 'closed');
    renderDisclosure({
      id: 'network-settings',
      title: 'Network settings',
      summary: 'Optional network controls.',
      tier: 'advanced'
    });
    await tick();

    const details = document.querySelector('details');
    expect(details?.open).toBe(false);
    expect(details?.querySelector('summary')?.getAttribute('aria-expanded')).toBe('false');
  });

  it('opens advanced sections by default when no section preference exists', async () => {
    window.localStorage.setItem('maxer-interface-preferences-v1', JSON.stringify({ mode: 'advanced' }));
    renderDisclosure({
      id: 'advanced-settings',
      title: 'Advanced settings',
      summary: 'Additional controls.',
      tier: 'advanced'
    });
    await tick();

    expect(document.querySelector('details')?.open).toBe(true);
    expect(document.querySelector('summary')?.getAttribute('aria-expanded')).toBe('true');
  });

  it('preserves a user toggle made before saved preferences initialize', async () => {
    window.localStorage.setItem('maxer-disclosure-v1:early-settings', 'closed');
    renderDisclosure({
      id: 'early-settings',
      title: 'Advanced data controls',
      summary: 'Sensitive workspace operations.',
      tier: 'advanced'
    });

    const details = document.querySelector('details');
    const summary = details?.querySelector('summary');
    expect(details?.open).toBe(false);

    summary?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    await tick();

    expect(details?.open).toBe(true);
    expect(summary?.getAttribute('aria-expanded')).toBe('true');
    expect(window.localStorage.getItem('maxer-disclosure-v1:early-settings')).toBe('open');
  });

  it('persists summary toggles and honors interface preference changes', async () => {
    renderDisclosure({
      id: 'keyboard-settings',
      title: 'Keyboard settings',
      summary: 'Keyboard controls.',
      tier: 'more'
    });
    await tick();

    const details = document.querySelector('details');
    const summary = details?.querySelector('summary');
    expect(details).not.toBeNull();
    expect(summary?.getAttribute('aria-controls')).toBe('keyboard-settings-content');
    expect(details?.open).toBe(false);

    summary?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    summary?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    await tick();
    expect(details?.open).toBe(true);
    expect(window.localStorage.getItem('maxer-disclosure-v1:keyboard-settings')).toBe('open');

    window.localStorage.setItem('maxer-interface-preferences-v1', JSON.stringify({ mode: 'advanced' }));
    window.dispatchEvent(new Event('maxer-ui-preferences-change'));
    await tick();
    expect(details?.open).toBe(true);

    if (!details) throw new Error('Expected the disclosure element to remain mounted.');
    details.open = false;
    details.dispatchEvent(new Event('toggle'));
    await tick();
    expect(window.localStorage.getItem('maxer-disclosure-v1:keyboard-settings')).toBe('closed');
  });
});
