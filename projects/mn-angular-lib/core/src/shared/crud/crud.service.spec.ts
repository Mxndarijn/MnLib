import { TestBed } from '@angular/core/testing';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { CrudService } from './crud.service';
import { API_BASE_URL } from './crud.tokens';
import { HttpResponse, HttpStatusCode, provideHttpClient, withXhr } from '@angular/common/http';
import { Observable } from 'rxjs';
import { FailureResult, Result } from './crud.model';

type TestEntity = {
  id: number;
  name: string;
};

class TestCrudService extends CrudService<TestEntity> {
  constructor() {
    super({ endpoint: '/test' });
  }
}

describe('CrudService', () => {
  let service: TestCrudService;
  let httpMock: HttpTestingController;
  const baseUrl = 'https://api.example.com';

  /** Subscribes and returns a getter for the last emitted result. */
  function capture<T>(source: Observable<Result<T>>): () => Result<T> | undefined {
    let last: Result<T> | undefined;
    source.subscribe((result) => (last = result));
    return () => last;
  }

  /** Answers the pending list request with an error and returns the failure the caller receives. */
  function failWith(
    body: string | object | null,
    status: number,
    statusText = 'Error',
  ): FailureResult {
    const result = capture(service.getAll());
    httpMock.expectOne(`${baseUrl}/test`).flush(body, { status, statusText });
    const value = result();
    expect(value?.ok).toBe(false);
    return value as FailureResult;
  }

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withXhr()),
        provideHttpClientTesting(),
        TestCrudService,
        { provide: API_BASE_URL, useValue: baseUrl },
      ],
    });

    service = TestBed.inject(TestCrudService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  describe('getAll', () => {
    it('returns the list on success from the base URL plus the endpoint', () => {
      const mockData: TestEntity[] = [{ id: 1, name: 'Test' }];
      const result = capture(service.getAll());

      const req = httpMock.expectOne(`${baseUrl}/test`);
      expect(req.request.method).toBe('GET');
      req.flush(mockData);

      expect(result()).toEqual(expect.objectContaining({ ok: true, data: mockData }));
    });

    it('sends query values as params, repeating arrays and skipping null and undefined', () => {
      service
        .getAll({
          search: 'term',
          active: true,
          page: 1,
          tags: ['a', 'b'],
          empty: null,
          missing: undefined,
        })
        .subscribe();

      const req = httpMock.expectOne((request) => request.url === `${baseUrl}/test`);
      const params = req.request.params;
      expect(params.get('search')).toBe('term');
      expect(params.get('active')).toBe('true');
      expect(params.get('page')).toBe('1');
      expect(params.getAll('tags')).toEqual(['a', 'b']);
      expect(params.has('empty')).toBe(false);
      expect(params.has('missing')).toBe(false);
      req.flush([]);
    });
  });

  describe('getById', () => {
    it('returns a single entity from the item URL', () => {
      const mockData: TestEntity = { id: 1, name: 'Test' };
      const result = capture(service.getById(1));

      const req = httpMock.expectOne(`${baseUrl}/test/1`);
      expect(req.request.method).toBe('GET');
      req.flush(mockData);

      expect(result()).toEqual(expect.objectContaining({ ok: true, data: mockData }));
    });
  });

  describe('writes', () => {
    it('create POSTs the payload to the endpoint', () => {
      const payload: Partial<TestEntity> = { name: 'New' };
      const mockResponse: TestEntity = { id: 1, name: 'New' };
      const result = capture(service.create(payload));

      const req = httpMock.expectOne(`${baseUrl}/test`);
      expect(req.request.method).toBe('POST');
      expect(req.request.body).toEqual(payload);
      req.flush(mockResponse);

      expect(result()).toEqual(expect.objectContaining({ ok: true, data: mockResponse }));
    });

    it('update PUTs and patch PATCHes the payload to the item URL', () => {
      service.update(1, { name: 'Updated' }).subscribe();
      const put = httpMock.expectOne(`${baseUrl}/test/1`);
      expect(put.request.method).toBe('PUT');
      expect(put.request.body).toEqual({ name: 'Updated' });
      put.flush({});

      service.patch(1, { name: 'Patched' }).subscribe();
      const patch = httpMock.expectOne(`${baseUrl}/test/1`);
      expect(patch.request.method).toBe('PATCH');
      expect(patch.request.body).toEqual({ name: 'Patched' });
      patch.flush({});
    });

    it('delete sends DELETE to the item URL', () => {
      service.delete(1).subscribe();

      const req = httpMock.expectOne(`${baseUrl}/test/1`);
      expect(req.request.method).toBe('DELETE');
      req.flush(null);
    });
  });

  describe('getAllResponse', () => {
    it('hands back the full response with its status in the meta', () => {
      const result = capture(service.getAllResponse({ page: 2 }));

      const req = httpMock.expectOne((request) => request.url === `${baseUrl}/test`);
      expect(req.request.params.get('page')).toBe('2');
      req.flush([{ id: 1, name: 'A' }], { headers: { 'X-Total': '1' } });

      const value = result();
      expect(value?.ok).toBe(true);
      if (value?.ok) {
        expect(value.data instanceof HttpResponse).toBe(true);
        expect(value.data.body).toEqual([{ id: 1, name: 'A' }]);
        expect(value.meta?.statusCode).toBe(200);
        expect(value.meta?.headers?.get('X-Total')).toBe('1');
      }
    });
  });

  describe('failures', () => {
    it('turns an error response into a failure result instead of throwing', () => {
      const failure = failWith(
        'Error',
        HttpStatusCode.InternalServerError,
        'Internal Server Error',
      );
      expect(failure.error.status).toBe(HttpStatusCode.InternalServerError);
      expect(failure.meta?.statusCode).toBe(HttpStatusCode.InternalServerError);
    });

    it('uses the backend message from the error body', () => {
      const failure = failWith({ message: 'Backend Error Message' }, 400);
      expect(failure.error.backendMessage).toBe('Backend Error Message');
      expect(failure.error.message).toBe('Backend Error Message');
    });

    it('falls back to a status message when the body carries none', () => {
      expect(failWith({}, 404).error.message).toBe('Not found');
      expect(failWith({}, 418).error.message).toBe('Request failed with status 418');
    });

    it('collects field validation errors, wrapping a single string in a list', () => {
      const failure = failWith(
        { errors: { email: ['Invalid format', 'Too short'], password: 'Required' } },
        422,
      );
      expect(failure.error.validationErrors).toEqual({
        email: ['Invalid format', 'Too short'],
        password: ['Required'],
      });
    });

    it('marks timeouts, rate limits and server errors as retryable, client errors not', () => {
      for (const status of [
        HttpStatusCode.RequestTimeout,
        HttpStatusCode.TooManyRequests,
        HttpStatusCode.InternalServerError,
        HttpStatusCode.BadGateway,
        HttpStatusCode.ServiceUnavailable,
        HttpStatusCode.GatewayTimeout,
      ]) {
        expect(failWith(null, status).error.retryable, `status ${status}`).toBe(true);
      }
      expect(failWith(null, HttpStatusCode.BadRequest).error.retryable).toBe(false);
    });

    it('reports a network error as an unknown status', () => {
      const result = capture(service.getById(1));
      httpMock.expectOne(`${baseUrl}/test/1`).error(new ProgressEvent('error'), { status: 0 });

      const value = result() as FailureResult;
      expect(value.ok).toBe(false);
      expect(value.error.status).toBeNull();
      expect(value.error.message).toBe('Unknown error');
      expect(value.error.retryable).toBe(false);
    });
  });
});
