import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  detectPdfImageFormat,
  isValidBrandingImageDataUrl,
  sanitizeSchoolBranding,
  validateBrandingPayload
} from './branding';

describe('branding utils', () => {
  it('validates supported branding image data URLs and rejects invalid ones', () => {
    const validPng = 'data:image/png;base64,iVBORw0KGgo=';
    const validJpg = 'data:image/jpeg;base64,/9j/4AAQ=';
    assert.equal(isValidBrandingImageDataUrl(validPng), true);
    assert.equal(isValidBrandingImageDataUrl(validJpg), true);
    assert.equal(isValidBrandingImageDataUrl(''), false);
    assert.equal(isValidBrandingImageDataUrl('https://evil.example/logo.png'), false);
    assert.equal(isValidBrandingImageDataUrl('data:image/svg+xml;base64,PHN2Zz4='), false);
    assert.equal(isValidBrandingImageDataUrl(`data:image/png;base64,${'A'.repeat(100100)}`), false);
  });

  it('detects jsPDF image format from data URL', () => {
    assert.equal(detectPdfImageFormat('data:image/png;base64,abc'), 'PNG');
    assert.equal(detectPdfImageFormat('data:image/webp;base64,abc'), 'WEBP');
    assert.equal(detectPdfImageFormat('data:image/jpeg;base64,abc'), 'JPEG');
  });

  it('sanitizes invalid branding values to empty strings', () => {
    const clean = sanitizeSchoolBranding({
      schoolLogoData: 'data:image/png;base64,iVBORw0KGgo=',
      schoolStampData: 'javascript:alert(1)',
      updatedBy: 'uid_admin'
    });
    assert.equal(clean.schoolLogoData, 'data:image/png;base64,iVBORw0KGgo=');
    assert.equal(clean.schoolStampData, '');
    assert.equal(clean.updatedBy, 'uid_admin');
  });

  it('validates branding payload strictly', () => {
    assert.deepEqual(
      validateBrandingPayload({
        schoolLogoData: '',
        schoolStampData: 'data:image/png;base64,iVBORw0KGgo=',
        updatedBy: 'uid_123'
      }),
      []
    );
    assert.ok(
      validateBrandingPayload({
        schoolLogoData: 'not-a-data-url',
        schoolStampData: '',
        updatedBy: ''
      }).includes('schoolLogoData_format_or_size')
    );
  });
});
