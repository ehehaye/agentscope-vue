import { base64ToBlob, sanitizeFilename, triggerDownload } from '@/utils/file';

describe('sanitizeFilename', () => {
  it('把各平台非法字符替换为下划线', () => {
    expect(sanitizeFilename('第 1 步 · a/b: c - 交付内容.docx')).toBe('第 1 步 · a_b_ c - 交付内容.docx');
  });

  it('裁剪首尾空白', () => {
    expect(sanitizeFilename('  export.docx  ')).toBe('export.docx');
  });

  it('清洗后为空时回退到 fallback', () => {
    expect(sanitizeFilename('///')).toBe('___');
    expect(sanitizeFilename('   ', 'fallback.docx')).toBe('fallback.docx');
    expect(sanitizeFilename(undefined)).toBe('export');
  });

  it('控制字符替换为空格', () => {
    expect(sanitizeFilename('a\nb\tc.docx')).toBe('a b c.docx');
    expect(sanitizeFilename('  \n a.docx \n')).toBe('a.docx');
  });

  it('规避 Windows 保留设备名', () => {
    expect(sanitizeFilename('CON.docx')).toBe('_CON.docx');
    expect(sanitizeFilename('com1')).toBe('_com1');
    expect(sanitizeFilename('报告-2026.docx')).toBe('报告-2026.docx');
  });

  it('超长文件名按 UTF-8 字节截断并保留扩展名', () => {
    const chinese = sanitizeFilename(`${'很'.repeat(100)}.docx`);
    expect(chinese).toBe(`${'很'.repeat(65)}.docx`);
    expect(new TextEncoder().encode(chinese).length).toBeLessThanOrEqual(200);

    const ascii = sanitizeFilename(`${'a'.repeat(300)}.docx`);
    expect(ascii).toBe(`${'a'.repeat(195)}.docx`);
  });
});

describe('base64ToBlob', () => {
  it('将 base64 转为指定 MIME 的 Blob，并兼容 data URL 前缀与空白', () => {
    const blob = base64ToBlob('data:image/png;base64, AQID\n', 'image/png');
    expect(blob.type).toBe('image/png');
    expect(blob.size).toBe(3);
  });

  it('缺少 MIME 时回退为 application/octet-stream', () => {
    expect(base64ToBlob('AQID').type).toBe('application/octet-stream');
  });
});

describe('triggerDownload', () => {
  it('用消毒后的文件名触发下载', () => {
    URL.createObjectURL = jest.fn(() => 'blob:mock');
    URL.revokeObjectURL = jest.fn();
    let downloaded = '';
    const clickSpy = jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function onDownload() {
      downloaded = this.download;
    });

    triggerDownload(new Blob(['x']), 'a/b: c.docx');

    expect(downloaded).toBe('a_b_ c.docx');
    expect(URL.createObjectURL).toHaveBeenCalledTimes(1);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:mock');
    clickSpy.mockRestore();
  });
});
