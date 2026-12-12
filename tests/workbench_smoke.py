"""Run local production QA. Usage: python tests/workbench_smoke.py [--capture] [--sweep]"""
import json
import os
from pathlib import Path
import sys
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread

os.environ['CUDA_VISIBLE_DEVICES'] = ''
ROOT = Path(__file__).resolve().parents[1]
WORK = ROOT / '.qnxscope-local'
TMP = WORK / 'tmp'
TMP.mkdir(exist_ok=True, parents=True)
os.environ.update(TEMP=str(TMP), TMP=str(TMP), TMPDIR=str(TMP))
os.environ.setdefault('PLAYWRIGHT_BROWSERS_PATH', str(WORK / 'browsers'))
from playwright.sync_api import sync_playwright

TABS = ['overview', 'buildfile', 'secpol', 'trace', 'porting', 'aps', 'codelab']
PUMP = 'medical-infusion-rtos'
ADAS = 'automotive-adas-71-to-80'
SENSOR = 'qnx8-sensor-resmgr'


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass


def metrics(page, tab, width):
    result = page.evaluate("""() => {
      const root = document.documentElement;
      const outside = [...document.querySelectorAll('header *,main *')].filter(e => {
        const r = e.getBoundingClientRect();
        return r.width > 0 && (r.x < -1 || r.right > innerWidth + 1)
          && !e.closest('.table-wrap,.editing,.diff,.generated,svg,details:not([open])');
      });
      return {viewport:[innerWidth,innerHeight], width:root.scrollWidth, height:root.scrollHeight,
        title:document.querySelector('h1').textContent,
        outside:outside.map(e => e.tagName+'.'+e.className).slice(0,8),
        active:document.querySelector('nav [aria-current]').hash};
    }""")
    print(width, tab, result, flush=True)
    assert result['active'] == '#' + tab
    assert result['width'] <= width and not result['outside'], result
    return result


def screenshot(page, name, width):
    dest = ROOT / 'docs' / 'images' if '--capture' in sys.argv and width == 1440 else WORK / str(width)
    dest.mkdir(exist_ok=True, parents=True)
    page.evaluate('() => document.fonts.ready')
    page.mouse.move(1, 1)
    page.evaluate('window.scrollTo(0,0)')
    page.screenshot(path=dest / (name + '.png'), animations='disabled', caret='hide')


def goto(page, tab):
    page.locator('nav a[href="#' + tab + '"]').click()
    page.locator('nav [aria-current][href="#' + tab + '"]').wait_for()
    page.evaluate('() => document.fonts.ready')


def click(page, name):
    page.get_by_role('button', name=name, exact=True).click()


def choose_lab(page, number):
    button = page.locator('.lab-nav button').nth(number - 1)
    button.click()
    page.locator('.lab-nav button:nth-child(' + str(number) + ')[aria-current="step"]').wait_for()
    page.wait_for_url('**/#codelab/' + str(number))


def lab_walkthrough(page):
    # Capture a real intermediate grade. Two completed labs, one remaining
    # dispatch-latency issue in the pump replay. Use the workbench controls.
    for number in [1, 2, 3]:
        choose_lab(page, number)
        click(page, 'Show Solution Diff')
        click(page, 'Use solution')
        if number == 3:
            source = page.locator('.lab-work textarea')
            late = source.input_value().replace('342,2101', '468,2101')
            source.fill(late.replace('365,2101', '490,2101').replace('370,2210', '495,2210'))
        click(page, 'Run Live Verifier')
    assert page.get_by_role('progressbar').get_attribute('value') == '2'
    assert '4/5 passed' in page.locator('.check-status').inner_text()
    assert '138 µs max dispatch' in page.locator('.lab-evidence').inner_text()


def open_workbench(browser, base, width, height, failures):
    context = browser.new_context(viewport={'width': width, 'height': height},
                                  device_scale_factor=1, accept_downloads=True,
                                  permissions=['clipboard-read', 'clipboard-write'])
    page = context.new_page()
    page.set_default_timeout(6000)
    page.on('console', lambda msg: failures.append(msg.text) if msg.type in ('error', 'warning') else None)
    page.on('pageerror', lambda err: failures.append(str(err)))
    page.on('response', lambda res: failures.append(str(res.status) + ' ' + res.url) if res.status >= 400 else None)
    page.on('requestfailed', lambda req: failures.append(req.url + ' ' + str(req.failure)))
    page.on('request', lambda req: failures.append('External request ' + req.url) if not req.url.startswith(base) else None)
    page.goto(base, wait_until='networkidle')
    page.locator('main h1').wait_for()
    return context, page


def sweep(browser, base, failures):
    sizes = [320, 360, 375, 414, 480, 520, 540, 640, 768, 820, 960, 1024, 1180, 1280, 1366, 1536, 1920]
    context, page = open_workbench(browser, base, sizes[0], 900, failures)
    problems = []
    for tab in TABS:
        goto(page, tab)
        if tab == 'buildfile':
            click(page, 'Unified Diff Patch')
        for width in sizes:
            page.set_viewport_size({'width':width,'height':900})
            result = page.evaluate("""() => {
              const bad = [...document.querySelectorAll('header *,main *')].filter(e => {
                const r = e.getBoundingClientRect();
                return r.width > 0 && (r.x < -1 || r.right > innerWidth + 1)
                  && !e.closest('.table-wrap,.editing,.diff,.generated,svg,details:not([open])');
              });
              return [document.documentElement.scrollWidth,
                bad.slice(0, 6).map(e => e.tagName + '.' + e.className)];
            }""")
            if result[0] > width or result[1]:
                problems.append((tab,width,result))
                screenshot(page,'sweep-'+tab,width)
    context.close()
    print('Extra layout checks:', len(sizes) * len(TABS), 'problems:',problems,flush=True)
    assert not problems


def inspect(browser, base, width, height, failures):
    context, page = open_workbench(browser, base, width, height, failures)
    preset = page.get_by_label('Sample preset')
    records = {}
    for tab in TABS:
        if tab == 'trace':
            preset.select_option(PUMP)
        elif tab == 'porting':
            preset.select_option(ADAS)
        elif tab == 'aps':
            preset.select_option(PUMP)
        goto(page, tab)
        if tab == 'buildfile':
            click(page, 'Unified Diff Patch')
        if tab == 'trace':
            selection = page.locator('rect[aria-label*="BLOCKED_MUTEX"]').first
            selection.focus()
            selection.blur()
        if tab == 'codelab':
            lab_walkthrough(page)
        records[tab] = metrics(page, tab, width)
        name = {'overview':'01-overview', 'buildfile':'02-buildfile-diff',
                'trace':'03-trace-profiler', 'aps':'04-aps-simulator',
                'codelab':'05-interactive-codelab', 'secpol':'06-secpol-toolchain'}.get(tab)
        if name:
            screenshot(page, name, width)
        else:
            page.screenshot(path=WORK / f'{width}-port.png')
    if '--quick' not in sys.argv:
        page.go_back()
        page.get_by_label('Edit adas-gateway.secpol').wait_for()
        page.go_forward()
        page.get_by_label('Edit pump-replay.csv').wait_for()
        for number in [3, 2, 1]:
            choose_lab(page, number)
            click(page, 'Reset lab')
        exercise(page, preset, base, width)
    context.close()
    return records

def download(page, label, suffix, check):
    with page.expect_download() as pending:
        click(page, label)
    doc = pending.value
    assert doc.suggested_filename.endswith(suffix), doc.suggested_filename
    text = doc.path().read_text(encoding='utf-8')
    assert check in text, (label, text[:200])
    return text


def exercise(page, preset, base, width):
    # No harness injection of answers or progress. Use each visible control.
    progress = page.get_by_role('progressbar', name='Lab completion')
    assert progress.get_attribute('value') == '0'
    for i in range(6):
        choose_lab(page, i + 1)
        click(page, 'Run Live Verifier')
        assert page.locator('.failed').count()
        page.locator('.command .copy').click()
        page.locator('.command .copy').get_by_text('Copied').wait_for()
        expected = page.locator('.command code').inner_text()
        copied = page.evaluate('navigator.clipboard.readText()')
        assert expected.strip().replace('\r\n','\n') == copied.strip().replace('\r\n','\n')
        click(page, 'Show Solution Diff')
        assert page.locator('.lab-checks .diff-row.add').count()
        click(page, 'Use solution')
        assert progress.get_attribute('value') == str(i)
        click(page, 'Run Live Verifier')
        assert page.locator('.check-status.ok').count() == 1
        assert progress.get_attribute('value') == str(i + 1)
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
        if i == 4:
            click(page, 'Open simulator')
            page.locator('nav a[href="#aps"][aria-current]').wait_for()
            assert page.get_by_label('critical_ctrl CPU percent').input_value() == '33'
            goto(page, 'codelab')
    assert 'All six labs passed' in page.locator('main').inner_text()
    download(page,'qnxscope.sarif','.sarif','"version": "2.1.0"')
    download(page,'qnx8-aarch64le.cmake','.cmake','gcc_ntoaarch64le')
    page.reload(wait_until='networkidle')
    assert progress.get_attribute('value') == '6'
    page.locator('.lab-work textarea').fill('echo incomplete')
    assert progress.get_attribute('value') == '5'
    click(page, 'Reset lab')
    click(page, 'Run Live Verifier')
    assert page.locator('.failed').count()
    print('Six grades, CLI clipboard, persistence and edit invalidation passed', width, flush=True)

    preset.select_option(PUMP)
    goto(page,'trace')
    page.locator('rect[aria-label*="READY, 1110 to 1980"]').focus()
    assert '870 µs' in page.locator('.slice-inspector').inner_text()
    goto(page, 'aps')
    click(page, 'Infusion pump')
    replay = json.loads(download(page,'Export replay','-replay.json','"timeline"'))
    assert replay['before']['summary']['deadlineMisses'] == 8
    assert replay['after']['summary']['p99ReadyUs'] == 150
    cursor = page.get_by_label('Timeline cursor in microseconds')
    cursor.fill('300')
    click(page, 'Next CPU interval')
    assert cursor.input_value() == '900'
    click(page, 'Play timeline')
    page.wait_for_function("Number(document.getElementById('timeline-cursor').value) > 900")
    click(page, 'Pause timeline')
    assert int(cursor.input_value()) > 900
    assert '2,500' in page.locator('.comparison').inner_text()
    assert '150' in page.locator('.comparison').inner_text()
    page.get_by_role('switch', name='PTHREAD_PRIO_INHERIT').click()
    assert page.locator('.comparison .values b').first.inner_text() == '8'
    page.get_by_role('switch', name='PTHREAD_PRIO_INHERIT').click()
    assert page.locator('.comparison .values b').first.inner_text() == '0'
    page.get_by_role('switch', name='APS isolation').click()
    click(page, 'ADAS CAN bus')
    page.get_by_role('switch', name='IRQ storm').click()
    click(page, 'Telemetry')
    click(page, '10 ms')
    page.get_by_label('Timeline cursor in microseconds').fill('2000')
    assert '2 ms' in page.locator('.scrub').inner_text()
    page.get_by_label('System CPU percent').fill('11')
    assert '101%' in page.get_by_role('alert').inner_text()
    page.get_by_label('System CPU percent').fill('10')
    page.get_by_label('critical_ctrl CPU percent').fill('10')
    page.get_by_label('sensor_fusion CPU percent').fill('65')
    page.get_by_label('Bankruptcy policy').select_option('REBOOT')
    assert 'Simulated REBOOT' in page.get_by_role('alert').inner_text()
    assert '8/8' in page.locator('.comparison').inner_text()
    page.get_by_label('Bankruptcy policy').select_option('CANCEL_BUDGET')
    click(page,'7.1 · aps create')
    download(page,'Download','.sh','aps create -b 10 -B 1 critical_ctrl')
    click(page,'7.1 · mkifs')
    download(page,'Download','.build','sched_aps sensor_fusion 65')
    click(page,'8.0 · FIFO launch')
    assert 'sched_aps' not in page.locator('.generated').inner_text()
    click(page,'Reset scenario')
    print('Faults, toggles, validation, zoom, cursor and exports passed', width, flush=True)

    preset.select_option(ADAS)
    goto(page,'overview')
    assert page.locator('.gauge-value').text_content() == '8'
    for fmt, suffix, key in [('sarif','.sarif','"artifactChanges"'), ('junit','.xml','<testsuites'),
                             ('markdown','.md','BLOCK_RELEASE'), ('json','.json','"totals"')]:
        page.get_by_label('Report format').select_option(fmt)
        download(page,'Export report',suffix,key)
    click(page, 'Preview fixes · 3 files')
    assert '58' in page.get_by_role('dialog').inner_text()
    download(page,'Download patch','.patch','@@ -')
    click(page, 'Apply fixes')
    assert page.locator('.gauge-value').text_content() == '58'
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
    click(page, 'Undo fixes')
    assert page.locator('.gauge-value').text_content() == '8'
    click(page, 'Next findings')
    click(page, 'Previous findings')
    page.locator('.queue a.inspect').first.click()
    page.locator('nav [aria-current][href="#buildfile"]').wait_for()
    assert page.locator('details[open] .rule').first.inner_text() == 'QNX8_ARCH_32BIT'
    click(page,'Apply QNX 8.0 Migration')
    assert 'io-sock -m pci' in page.locator('textarea').first.input_value()
    goto(page,'secpol')
    click(page,'Apply policy fixes')
    assert 'interruptevent' not in page.locator('textarea').first.input_value()
    click(page,'x86_64')
    download(page,'Download CMake','.cmake','gcc_ntox86_64')
    goto(page,'porting')
    click(page,'Apply source fixes')
    assert 'rcvid_t rcvid' in page.locator('textarea').first.input_value()
    page.get_by_label('Project name').fill('bad value')
    assert page.locator('[aria-invalid=true]').count() == 1
    page.get_by_label('Project name').fill('test_app')
    page.get_by_label('Target architecture').select_option('x86_64')
    click(page,'run-qemu-x86_64.sh')
    download(page,'Download','.sh','qemu-system-x86_64')
    page.locator('input[type=file]').set_input_files({'name':'local.c','mimeType':'text/plain','buffer':b'int rcvid;'})
    page.get_by_label('Edit local.c').wait_for()
    assert 'PORT_RCVID_INT_TYPE' in page.locator('main').inner_text()
    preset.select_option(SENSOR)
    goto(page,'overview')
    assert page.locator('.gauge-value').text_content() == '100'
    goto(page, 'porting')
    page.get_by_label('Edit main.c').fill('   ')
    goto(page, 'overview')
    assert page.get_by_role('alert').count() == 1
    assert page.get_by_role('button', name='Export report').is_disabled()
    assert 'NO_DATA' in page.locator('.gate').inner_text()
    click(page, 'Reset Preset')
    assert 'QNX8_VERIFIED' in page.locator('.gate').inner_text()
    for anchor in page.locator('a[href^="#"]').evaluate_all('(nodes) => nodes.map(n => n.hash.substring(1))'):
        assert anchor in TABS or anchor == 'workbench', anchor
    for i in range(1, 7):
        page.goto(base + '#codelab/' + str(i))
        page.locator('.lab-nav button:nth-child(' + str(i) + ')[aria-current="step"]').wait_for()
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
    page.reload(wait_until='networkidle')
    page.get_by_label('Edit qnxscope-ci.sh').wait_for()
    print('Downloads, preview, undo, inspector links, fixes, upload and toolchains passed', width, flush=True)

def main():
    assert (ROOT / 'dist' / 'index.html').exists(), 'Run npm run build first.'
    handler = partial(Quiet, directory=str(ROOT / 'dist'))
    failures, measurements = [], {}
    with ThreadingHTTPServer(('127.0.0.1', 0), handler) as server, sync_playwright() as pw:
        Thread(target=server.serve_forever, daemon=True).start()
        base = f'http://127.0.0.1:{server.server_port}/'
        profile = WORK / 'browser-home'
        profile.mkdir(exist_ok=True)
        browser = pw.chromium.launch(headless=True,
            env={**os.environ, **{k:str(profile) for k in ('USERPROFILE','HOME','LOCALAPPDATA','APPDATA')}},
            args=['--disable-gpu', '--disable-gpu-compositing', '--disable-gpu-rasterization',
                  '--disable-accelerated-2d-canvas', '--disable-webgl', '--disable-webgl2',
                  '--disable-breakpad', '--disable-crash-reporter', '--disable-background-networking'])
        print('Chromium', browser.version)
        try:
            if '--sweep' in sys.argv:
                sweep(browser, base, failures)
            for width, height in [(1440, 900), (390, 844)]:
                measurements[width] = inspect(browser, base, width, height, failures)
        finally:
            browser.close()
            server.shutdown()
            print('Browser errors, warnings or unexpected requests:', failures)
    assert not failures, failures
    (WORK / 'metrics.json').write_text(json.dumps(measurements, indent=2), encoding='utf-8')


if __name__ == '__main__':
    main()
