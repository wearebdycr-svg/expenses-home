import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import {
  AccessControl,
  BiometricAuthError,
  type NativeBiometricPlugin,
} from '@capgo/capacitor-native-biometric';
import {
  BIOMETRIC_SERVER_KEY,
  BiometricAuthService,
} from './biometric-auth.service';

describe('BiometricAuthService', () => {
  let service: BiometricAuthService;
  let mockPlugin: {
    isAvailable: ReturnType<typeof vi.fn>;
    isCredentialsSaved: ReturnType<typeof vi.fn>;
    setCredentials: ReturnType<typeof vi.fn>;
    getSecureCredentials: ReturnType<typeof vi.fn>;
    deleteCredentials: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(BiometricAuthService);
    mockPlugin = {
      isAvailable: vi.fn().mockResolvedValue({ isAvailable: true }),
      isCredentialsSaved: vi.fn().mockResolvedValue({ isSaved: false }),
      setCredentials: vi.fn().mockResolvedValue(undefined),
      getSecureCredentials: vi.fn().mockResolvedValue({
        username: 'benny@familia.com',
        password: 'secret-password',
      }),
      deleteCredentials: vi.fn().mockResolvedValue(undefined),
    };
    service.setPluginForTesting(mockPlugin as unknown as NativeBiometricPlugin);
  });

  it('starts unavailable in test/web environment', () => {
    expect(service.isAvailable()).toBe(false);
    expect(service.hasSavedCredentials()).toBe(false);
    expect(service.canUseBiometric()).toBe(false);
  });

  it('detects biometric availability and saved credentials via refreshAvailability', async () => {
    mockPlugin.isCredentialsSaved.mockResolvedValue({ isSaved: true });

    await service.refreshAvailability();

    expect(service.isAvailable()).toBe(true);
    expect(service.hasSavedCredentials()).toBe(true);
    expect(service.canUseBiometric()).toBe(true);
  });

  it('saves credentials protected by BIOMETRY_ANY in hardware keystore', async () => {
    await service.refreshAvailability();
    const saved = await service.saveCredentials('benny@familia.com', 'secret123');

    expect(saved).toBe(true);
    expect(mockPlugin.setCredentials).toHaveBeenCalledWith(
      expect.objectContaining({
        server: BIOMETRIC_SERVER_KEY,
        username: 'benny@familia.com',
        password: 'secret123',
        accessControl: AccessControl.BIOMETRY_ANY,
      }),
    );
    expect(service.hasSavedCredentials()).toBe(true);
  });

  it('returns decrypted credentials when getSecureCredentials succeeds', async () => {
    mockPlugin.isCredentialsSaved.mockResolvedValue({ isSaved: true });
    await service.refreshAvailability();

    const creds = await service.unlockCredentials();

    expect(creds).toEqual({
      username: 'benny@familia.com',
      password: 'secret-password',
    });
    expect(mockPlugin.getSecureCredentials).toHaveBeenCalledWith(
      expect.objectContaining({ server: BIOMETRIC_SERVER_KEY }),
    );
  });

  it('resets hasSavedCredentials when Keystore reports NO_PROTECTED_CREDENTIALS_FOUND', async () => {
    mockPlugin.isCredentialsSaved.mockResolvedValue({ isSaved: true });
    await service.refreshAvailability();
    mockPlugin.getSecureCredentials.mockRejectedValue({
      code: BiometricAuthError.NO_PROTECTED_CREDENTIALS_FOUND,
    });

    const creds = await service.unlockCredentials();

    expect(creds).toBeNull();
    expect(service.hasSavedCredentials()).toBe(false);
  });

  it('clears saved credentials via deleteCredentials', async () => {
    mockPlugin.isCredentialsSaved.mockResolvedValue({ isSaved: true });
    await service.refreshAvailability();

    await service.clearCredentials();

    expect(mockPlugin.deleteCredentials).toHaveBeenCalledWith({
      server: BIOMETRIC_SERVER_KEY,
    });
    expect(service.hasSavedCredentials()).toBe(false);
  });
});
