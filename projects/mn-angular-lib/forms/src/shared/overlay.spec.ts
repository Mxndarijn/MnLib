import type { MockedObject } from 'vitest';
import { DestroyRef, Renderer2, RendererFactory2 } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import {
  MnBodyScrollLock,
  MnOverlayListeners,
  MnOverlayListenerHandlers,
  portalToBody,
} from './overlay';

/** A real renderer, so listeners go through Angular's event plugins exactly as in a component. */
function renderer(): Renderer2 {
  return TestBed.inject(RendererFactory2).createRenderer(null, null);
}

/** Spies for every handler, so a spec can assert which listener fired. */
function handlerSpies(): MockedObject<MnOverlayListenerHandlers> {
  return {
    click: vi.fn().mockName('handlers.click'),
    escape: vi.fn().mockName('handlers.escape'),
    scrollOrResize: vi.fn().mockName('handlers.scrollOrResize'),
  };
}

describe('MnOverlayListeners', () => {
  let handlers: MockedObject<MnOverlayListenerHandlers>;
  let listeners: MnOverlayListeners;

  beforeEach(() => {
    handlers = handlerSpies();
    listeners = new MnOverlayListeners(renderer(), handlers);
  });

  afterEach(() => listeners.detach());

  it('listens to nothing until attached', () => {
    document.body.click();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    window.dispatchEvent(new Event('scroll'));
    window.dispatchEvent(new Event('resize'));

    expect(listeners.attached).toBe(false);
    expect(handlers.click).not.toHaveBeenCalled();
    expect(handlers.escape).not.toHaveBeenCalled();
    expect(handlers.scrollOrResize).not.toHaveBeenCalled();
  });

  it('routes document clicks, Escape and window scroll/resize once attached', () => {
    listeners.attach();

    document.body.click();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    window.dispatchEvent(new Event('scroll'));
    window.dispatchEvent(new Event('resize'));

    expect(handlers.click).toHaveBeenCalledTimes(1);
    expect(handlers.escape).toHaveBeenCalledTimes(1);
    expect(handlers.scrollOrResize).toHaveBeenCalledTimes(2);
  });

  it('keeps the keydown.escape semantics: other keys and modified Escape are ignored', () => {
    listeners.attach();

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    document.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', shiftKey: true, bubbles: true }),
    );

    expect(handlers.escape).not.toHaveBeenCalled();
  });

  it('installs each listener once however often it is attached', () => {
    listeners.attach();
    listeners.attach();

    document.body.click();

    expect(handlers.click).toHaveBeenCalledTimes(1);
  });

  it('stops listening when detached', () => {
    listeners.attach();
    listeners.detach();

    document.body.click();
    window.dispatchEvent(new Event('resize'));

    expect(listeners.attached).toBe(false);
    expect(handlers.click).not.toHaveBeenCalled();
    expect(handlers.scrollOrResize).not.toHaveBeenCalled();
  });

  it('detaches when the given DestroyRef is destroyed', () => {
    let destroy: () => void = () => undefined;
    const destroyRef = {
      onDestroy: (callback: () => void) => {
        destroy = callback;
        return () => undefined;
      },
    } as unknown as DestroyRef;
    const owned = new MnOverlayListeners(renderer(), handlers, destroyRef);
    owned.attach();

    destroy();
    document.body.click();

    expect(owned.attached).toBe(false);
    expect(handlers.click).not.toHaveBeenCalled();
  });
});

describe('MnBodyScrollLock', () => {
  afterEach(() => document.body.style.removeProperty('overflow'));

  it('locks the body and restores the previous inline overflow', () => {
    document.body.style.overflow = 'clip';
    const lock = new MnBodyScrollLock(renderer());

    lock.lock();
    expect(document.body.style.overflow).toBe('hidden');

    lock.unlock();
    expect(document.body.style.overflow).toBe('clip');
  });

  it('ignores a second lock, so the original value survives', () => {
    const lock = new MnBodyScrollLock(renderer());
    lock.lock();
    lock.lock();
    lock.unlock();

    expect(document.body.style.overflow).toBe('');
  });
});

describe('portalToBody', () => {
  it('moves an element to the body and detaches it again when the query clears', () => {
    const host = document.createElement('div');
    const panel = document.createElement('div');
    host.appendChild(panel);
    const r = renderer();

    const current = portalToBody(r, panel, null);
    expect(current).toBe(panel);
    expect(panel.parentElement).toBe(document.body);

    expect(portalToBody(r, null, current)).toBeNull();
    expect(panel.parentElement).toBeNull();
  });
});
