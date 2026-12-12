import { HttpClient } from '@angular/common/http';
import { Injector, runInInjectionContext } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MnLanguageService } from './mn-language.service';
import { MnTranslatePipe } from './mn-translate.pipe';

describe('MnTranslatePipe', () => {
  let lang: MnLanguageService;
  let pipe: MnTranslatePipe;

  beforeEach(async () => {
    TestBed.configureTestingModule({ providers: [{ provide: HttpClient, useValue: {} }] });
    lang = TestBed.inject(MnLanguageService);
    lang.registerTranslations('en', { greet: 'Hello {{name}}', plain: 'Plain' });
    lang.registerTranslations('nl', { greet: 'Hallo {{name}}', plain: 'Gewoon' });
    pipe = runInInjectionContext(TestBed.inject(Injector), () => new MnTranslatePipe());
  });

  it('translates once per key, params, locale and revision', async () => {
    const spy = vi.spyOn(lang, 'translate');
    expect(pipe.transform('greet', { name: 'Ada' })).toBe('Hello Ada');
    expect(pipe.transform('greet', { name: 'Ada' })).toBe('Hello Ada');
    expect(pipe.transform('greet', { name: 'Ada' })).toBe('Hello Ada');
    expect(spy).toHaveBeenCalledTimes(1);

    expect(pipe.transform('greet', { name: 'Grace' })).toBe('Hello Grace');
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it('translates again after a locale switch or new texts', async () => {
    expect(pipe.transform('plain')).toBe('Plain');
    await lang.setLocale('nl');
    expect(pipe.transform('plain')).toBe('Gewoon');
    lang.registerTranslations('nl', { plain: 'Nieuw' });
    expect(pipe.transform('plain')).toBe('Nieuw');
  });
});

describe('MnLanguageService flattened bundles', () => {
  let lang: MnLanguageService;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [{ provide: HttpClient, useValue: {} }] });
    lang = TestBed.inject(MnLanguageService);
  });

  it('resolves nested, flat and mixed keys', () => {
    lang.registerTranslations('en', {
      form: { email: { label: 'Email' } },
      'flat.key': 'Flat',
      mixed: { 'a.b': 'Mixed' },
    });
    expect(lang.t('form.email.label')).toBe('Email');
    expect(lang.t('flat.key')).toBe('Flat');
    expect(lang.t('mixed.a.b')).toBe('Mixed');
    expect(lang.translateIfPresent('form.email')).toBeUndefined();
  });

  it('merges a later registration key by key instead of replacing a subtree', () => {
    lang.registerTranslations('en', { form: { a: 'A', b: 'B' } });
    lang.registerTranslations('en', { form: { b: 'B2' } });
    expect(lang.t('form.a')).toBe('A');
    expect(lang.t('form.b')).toBe('B2');
  });

  it('does not treat inherited object properties as translations', () => {
    expect(lang.translateIfPresent('constructor')).toBeUndefined();
  });
});
