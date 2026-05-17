import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { AuthenticatedUser, LoginResponseDto, Role } from '@turbovets/data';
import { AuthService } from './auth.service';

const TOKEN_KEY = 'tv-access-token';
const USER_KEY = 'tv-user';

const mockUser: AuthenticatedUser = {
  id: 'user-1',
  email: 'alice@example.com',
  firstName: 'Alice',
  lastName: 'Smith',
  role: Role.Admin,
  organizationId: 'org-1',
};

const mockLoginResponse: LoginResponseDto = {
  accessToken: 'jwt-token-xyz',
  user: mockUser,
};

describe('AuthService', () => {
  let service: AuthService;
  let httpMock: HttpTestingController;
  let routerSpy: jest.Mocked<Pick<Router, 'navigateByUrl'>>;

  beforeEach(() => {
    localStorage.clear();
    routerSpy = { navigateByUrl: jest.fn().mockResolvedValue(true) };

    TestBed.configureTestingModule({
      providers: [
        AuthService,
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: Router, useValue: routerSpy },
      ],
    });

    service = TestBed.inject(AuthService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
    localStorage.clear();
  });

  // ── initial state ─────────────────────────────────────────────────────────

  describe('initial state', () => {
    it('isAuthenticated() is false when localStorage has no token', () => {
      expect(service.isAuthenticated()).toBe(false);
    });

    it('user() is null when localStorage has no stored user', () => {
      expect(service.user()).toBeNull();
    });

    it('reads token from localStorage on construction', () => {
      localStorage.setItem(TOKEN_KEY, 'existing-token');
      // Re-create service to pick up pre-set localStorage value
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [
          AuthService,
          provideHttpClient(),
          provideHttpClientTesting(),
          { provide: Router, useValue: routerSpy },
        ],
      });
      const freshService = TestBed.inject(AuthService);
      expect(freshService.isAuthenticated()).toBe(true);
      TestBed.inject(HttpTestingController).verify();
    });

    it('reads user from localStorage on construction', () => {
      localStorage.setItem(USER_KEY, JSON.stringify(mockUser));
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [
          AuthService,
          provideHttpClient(),
          provideHttpClientTesting(),
          { provide: Router, useValue: routerSpy },
        ],
      });
      const freshService = TestBed.inject(AuthService);
      expect(freshService.user()?.email).toBe(mockUser.email);
      TestBed.inject(HttpTestingController).verify();
    });
  });

  // ── login ─────────────────────────────────────────────────────────────────

  describe('login', () => {
    it('POSTs credentials to /auth/login', () => {
      service.login('alice@example.com', 'password').subscribe();
      const req = httpMock.expectOne((r) => r.url.includes('/auth/login'));
      expect(req.request.method).toBe('POST');
      expect(req.request.body).toEqual({ email: 'alice@example.com', password: 'password' });
      req.flush(mockLoginResponse);
    });

    it('sets isAuthenticated() to true after successful login', () => {
      service.login('alice@example.com', 'password').subscribe();
      const req = httpMock.expectOne((r) => r.url.includes('/auth/login'));
      req.flush(mockLoginResponse);
      expect(service.isAuthenticated()).toBe(true);
    });

    it('exposes the user after successful login', () => {
      service.login('alice@example.com', 'password').subscribe();
      const req = httpMock.expectOne((r) => r.url.includes('/auth/login'));
      req.flush(mockLoginResponse);
      expect(service.user()?.email).toBe(mockUser.email);
    });

    it('persists token to localStorage after login', () => {
      service.login('alice@example.com', 'password').subscribe();
      const req = httpMock.expectOne((r) => r.url.includes('/auth/login'));
      req.flush(mockLoginResponse);
      expect(localStorage.getItem(TOKEN_KEY)).toBe('jwt-token-xyz');
    });

    it('navigates to "/" after successful login', () => {
      service.login('alice@example.com', 'password').subscribe();
      const req = httpMock.expectOne((r) => r.url.includes('/auth/login'));
      req.flush(mockLoginResponse);
      expect(routerSpy.navigateByUrl).toHaveBeenCalledWith('/');
    });
  });

  // ── logout ────────────────────────────────────────────────────────────────

  describe('logout', () => {
    beforeEach(() => {
      // Prime the service with a session
      service.login('alice@example.com', 'password').subscribe();
      const req = httpMock.expectOne((r) => r.url.includes('/auth/login'));
      req.flush(mockLoginResponse);
    });

    it('clears isAuthenticated() after logout', () => {
      service.logout();
      expect(service.isAuthenticated()).toBe(false);
    });

    it('clears user() after logout', () => {
      service.logout();
      expect(service.user()).toBeNull();
    });

    it('removes token from localStorage after logout', () => {
      service.logout();
      expect(localStorage.getItem(TOKEN_KEY)).toBeNull();
    });

    it('removes user from localStorage after logout', () => {
      service.logout();
      expect(localStorage.getItem(USER_KEY)).toBeNull();
    });

    it('navigates to /login after logout', () => {
      routerSpy.navigateByUrl.mockClear();
      service.logout();
      expect(routerSpy.navigateByUrl).toHaveBeenCalledWith('/login');
    });
  });
});
