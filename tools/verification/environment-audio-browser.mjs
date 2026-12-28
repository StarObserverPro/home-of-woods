/** Exercise the real pause menu and audio owner after the visual captures finish. */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';

export async function checkAudioControls(page) {
  const {grid, title, help, targets} = await page.locator('.environment-audio-controls').evaluate(section => {
    const box = element => {
      const {left, right, top, bottom, width, height} = element.getBoundingClientRect();
      return {left, right, top, bottom, width, height};
    };
    const toggle = section.querySelector('#environment-audio-toggle');
    const range = section.querySelector('#environment-audio-volume');
    const help = section.querySelector('.audio-heading [data-help]');
    return {
      grid:{content:box(section), heading:box(section.querySelector('.audio-heading')),
        toggle:box(toggle), label:box(range.closest('label')), range:box(range)},
      title:box(section.querySelector('#environment-audio-heading')), help:box(help),
      targets:[toggle, range, help].map(element => {
        const {x, y, width, height} = element.getBoundingClientRect();
        return {id:element.id || element.getAttribute('aria-label'), x, y, width, height};
      }),
    };
  });
  for (const target of targets) assert.ok(target.width >= 44 && target.height >= 44, target.id + ': usable control target');
  for (const [key, value] of Object.entries(grid)) {
    assert.ok(Math.abs(value.left-grid.content.left) <= 1, key + ': shared content left edge');
    assert.ok(Math.abs(value.right-grid.content.right) <= 1, key + ': shared content right edge');
  }
  assert.ok(Math.abs(title.left-grid.heading.left) <= 1 && Math.abs(help.right-grid.heading.right) <= 1,
    'Title and help anchor the left and right ends of the heading row');
  assert.ok(title.right <= help.left, 'The title must not overlap help');
  return {controls:targets, grid};
}

export async function reviewEnvironmentAudio({page, context, out, name, viewport}) {
  const report = {status:'running', name, checks:[], samples:[], limits:[
    'The menu clicks unlock the real browser AudioContext. Offline WAVs use the same synthesis graph and world queries; they do not record a physical output device.',
    'The enclosed sample compares the cabin acoustic envelope at the same world position; it is not a claim that this script navigates the character into the cabin.',
  ]};
  const file = path.join(out, name + '-environment-audio.json');
  const save = () => fs.writeFile(file, JSON.stringify(report, null, 2));
  const read = () => page.evaluate(() => window.__HOW_AUDIO_REVIEW__.read());
  const wait = predicate => page.waitForFunction(predicate, undefined, {timeout:90000, polling:100});
  const button = label => page.getByRole('button', {name:label, exact:true});
  const diagnostics = async show => page.locator('details.diagnostics').evaluate((element, show) => {
    element.style.display = show ? '' : 'none'; if (show) element.open = true;
  }, show);
  const screenshotState = () => page.evaluate(() => {
    const current = JSON.parse(document.querySelector('#runtime-stats')?.textContent ?? '{}').current;
    const hold = window.__HOW_CAPTURE_HOLD__.read();
    return {loop:hold.loop, owners:hold.owners, frameWork:current?.frameWork,
      audio:window.__HOW_AUDIO_REVIEW__.read(), viewport:{width:innerWidth,height:innerHeight},
      menuVisible:!!document.querySelector('.environment-audio-controls')?.getBoundingClientRect().width};
  });
  const screenshot = async suffix => {
    // Read the actual composited viewport, as the existing Timber review does.
    // Playwright's screenshot preparation may wait for RAF stability even when
    // the real presentation loop is stopped under software rendering.
    for (let attempt = 1; attempt <= 2; attempt++) {
      await wait(() => {
        const current = JSON.parse(document.querySelector('#runtime-stats')?.textContent ?? '{}').current;
        return document.fonts.status === 'loaded' && current?.frameWork?.pending === 0 &&
          window.__HOW_CAPTURE_HOLD__.read().loop.mode === 'stopped';
      });
      const before = await screenshotState();
      assert.equal(before.owners.manualPause, true); assert.equal(before.menuVisible, true);
      assert.deepEqual(before.viewport, viewport); assert.equal(before.audio.volume, .3);
      const session = await context.newCDPSession(page);
      let timer;
      try {
        const frame = await Promise.race([
          session.send('Page.captureScreenshot', {format:'png',fromSurface:true,captureBeyondViewport:false}),
          new Promise((_, reject) => {timer = setTimeout(() => {
            const error = new Error('Composited audio-menu screenshot timed out after 45000ms');
            error.name = 'TimeoutError'; reject(error);
          }, 45000);}),
        ]);
        await fs.writeFile(path.join(out, name + '-environment-audio-' + suffix + '.png'), Buffer.from(frame.data, 'base64'));
        return;
      } catch (error) {
        report.screenshotAttempts ??= [];
        report.screenshotAttempts.push({suffix,attempt,error:String(error),before,after:await screenshotState()});
        if (error.name !== 'TimeoutError' || attempt === 2) throw error;
      } finally {clearTimeout(timer); await session.detach().catch(() => {});}
    }
  };
  const pause = async () => {
    const paused = await page.evaluate(() => window.__HOW_CAPTURE_HOLD__.read().owners.manualPause);
    if (!paused) await button('暂停').click();
    await wait(() => window.__HOW_CAPTURE_HOLD__.read().loop.mode === 'stopped');
    await button('声音').click();
  };
  const resume = async () => {
    await button('休息').click(); await button('回到山谷').click();
    await wait(() => {const s = window.__HOW_AUDIO_REVIEW__.read(); return s.contextState === 'running' && !s.blocked && s.audible;});
  };
  try {
    await wait(() => !!window.__HOW_AUDIO_REVIEW__);
    // The image comparison is already complete. Return through the existing
    // inspector control so live audio follows the actual player/camera owner.
    const inspected = await page.evaluate(() => window.__HOW_CAPTURE_HOLD__.read().owners.inspectionOpen);
    if (inspected) {
      await diagnostics(true); await button('结束场景检视').click();
    }
    await diagnostics(false);
    await page.setViewportSize(viewport);
    await pause();
    const initial = await read(); report.initial = initial;
    assert.equal(initial.enabled, false, 'Every entry starts with ambience off');
    assert.equal(initial.contextState, 'uninitialized', 'No AudioContext before a gesture');
    assert.equal(initial.liveSources, 0);
    const toggle = page.locator('#environment-audio-toggle');
    assert.equal(await toggle.getAttribute('aria-pressed'), 'false');
    await toggle.click();
    await wait(() => {const s = window.__HOW_AUDIO_REVIEW__.read(); return s.enabled && s.unlocked && s.contextState === 'suspended';});
    const unlocked = await read();
    assert.equal(unlocked.blocked, true); assert.equal(unlocked.audible, false);
    assert.equal(unlocked.liveSources, 4, 'Four bounded ambient sources');
    report.checks.push({name:'gesture-unlock-while-paused', state:unlocked});

    const volume = page.locator('#environment-audio-volume');
    await volume.focus(); await page.keyboard.press('Home');
    for (let i = 0; i < 6; i++) await page.keyboard.press('ArrowRight');
    await wait(() => Math.abs(window.__HOW_AUDIO_REVIEW__.read().volume - .3) < 1e-8);
    Object.assign(report, await checkAudioControls(page));
    await screenshot('menu');
    await page.locator('main[data-how-ui="timber"]').evaluate(element => {element.dataset.uiGridDebug = 'true';});
    await wait(() => !!document.querySelector('[data-ui-grid-overlay] svg'));
    await screenshot('grid');
    await page.locator('main[data-how-ui="timber"]').evaluate(element => {delete element.dataset.uiGridDebug;});
    await wait(() => !document.querySelector('[data-ui-grid-overlay]'));
    report.checks.push({name:'actual-volume-control', volume:(await read()).volume});

    // The declared-size menu and grid evidence is complete. Keep the following
    // real camera/audio/lifecycle input responsive under software WebGL; this
    // viewport is functional evidence, not another full-size visual capture.
    report.functionalViewport = {width:320, height:240};
    await page.setViewportSize(report.functionalViewport);
    await resume();
    const playing = await read(); report.checks.push({name:'resume-audible-owner', state:playing});
    assert.equal(playing.liveSources, 4);
    if (await button('镜头').getAttribute('aria-expanded') !== 'true') await button('镜头').click();
    await button('镜头右转').click();
    await page.waitForFunction(before => {
      const forward = window.__HOW_AUDIO_REVIEW__.read().mix?.forward;
      return forward && Math.hypot(forward.x - before.x, forward.z - before.z) > .05;
    }, playing.mix.forward, {timeout:90000, polling:100});
    const turned = await read();
    report.checks.push({name:'actual-camera-updates-spatial-pan', before:playing.mix, after:turned.mix});
    if (await button('镜头').getAttribute('aria-expanded') === 'true') await button('镜头').click();

    // Some headless backends keep every tab visible. Record that limit instead
    // of redefining document.hidden and claiming a browser lifecycle test.
    const other = await context.newPage();
    try {
      await other.goto('about:blank'); await other.bringToFront();
      const hidden = await page.evaluate(() => document.hidden);
      if (hidden) {
        await wait(() => {const s = window.__HOW_AUDIO_REVIEW__.read(); return s.blocked && !s.audible && s.contextState === 'suspended';});
        report.checks.push({name:'actual-hidden-tab-suspends', state:await read()});
      } else report.limits.push('This headless browser kept both tabs visible. Document-hidden handling is covered by the owner/runtime tests, not established by this tab switch.');
      await page.bringToFront();
    } finally {await other.close();}
    await wait(() => {const s = window.__HOW_AUDIO_REVIEW__.read(); return !s.blocked && s.audible;});
    await pause();
    const immediate = await read();
    assert.equal(immediate.blocked, true); assert.equal(immediate.audible, false);
    await wait(() => window.__HOW_AUDIO_REVIEW__.read().contextState === 'suspended');
    report.checks.push({name:'pause-stops-audio-with-loop', state:await read()});
    await toggle.click();
    await wait(() => !window.__HOW_AUDIO_REVIEW__.read().enabled);
    assert.equal((await read()).audible, false);
    await toggle.click();
    await wait(() => window.__HOW_AUDIO_REVIEW__.read().enabled);
    assert.equal((await read()).liveSources, 4, 'Repeated toggles reuse the bounded graph');
    report.checks.push({name:'off-on-does-not-accumulate-sources', state:await read()});

    if (name === 'desktop') {
      const before = await read();
      const cases = [
        {name:'forest-current', options:{}},
        {name:'creek-forward', options:{listener:{x:3,z:48},forward:{x:0,z:-1},space:'outdoor'}},
        {name:'creek-reverse', options:{listener:{x:3,z:48},forward:{x:0,z:1},space:'outdoor'}},
        {name:'creek-enclosed', options:{listener:{x:3,z:48},forward:{x:0,z:-1},space:'cabin'}},
      ];
      for (const item of cases) {
        const result = await page.evaluate(options => window.__HOW_AUDIO_REVIEW__.render(options), {seconds:8,volume:.4,...item.options});
        const bytes = Buffer.from(result.wavBase64, 'base64'), wav = name + '-' + item.name + '.wav';
        assert.equal(bytes.subarray(0,4).toString(), 'RIFF');
        assert.equal(result.metrics.sampleRate, 48000); assert.equal(result.metrics.channels, 2);
        assert.ok(result.metrics.peak > 1e-5 && result.metrics.peak < 1, wav + ': nonempty unclipped output');
        await fs.writeFile(path.join(out, wav), bytes);
        report.samples.push({name:item.name, file:wav, requested:item.options, bytes:bytes.length,
          sha256:createHash('sha256').update(bytes).digest('hex'), metrics:result.metrics, mix:result.mix});
      }
      const [forest, forward, reverse, enclosed] = report.samples;
      assert.ok(forward.mix.creek.gain > (forest.mix.creek?.gain ?? 0), 'Actual creek location increases water gain');
      assert.ok(forward.mix.creek.pan * reverse.mix.creek.pan < 0, 'Turning reverses creek azimuth');
      assert.ok((forward.metrics.rms[0]-forward.metrics.rms[1]) * (reverse.metrics.rms[0]-reverse.metrics.rms[1]) < 0,
        'The rendered stereo energy follows the opposite headings');
      assert.ok(enclosed.metrics.rms[0] + enclosed.metrics.rms[1] < (forward.metrics.rms[0] + forward.metrics.rms[1]) * .3,
        'Cabin envelope attenuates the same source field');
      const after = await read();
      for (const key of ['enabled','unlocked','blocked','disposed','volume','contextState','liveSources','liveNodes'])
        assert.equal(after[key], before[key], 'Offline rendering preserves live ' + key);
      report.checks.push({name:'same-graph-offline-spatial-samples', liveStateUnchanged:true});
    }

    await resume();
    await page.evaluate(() => {window.__HOW_PREVIOUS_AUDIO_REVIEW__ = window.__HOW_AUDIO_REVIEW__;});
    await diagnostics(true); await button('卸载并重入').click();
    await wait(() => {const s = window.__HOW_PREVIOUS_AUDIO_REVIEW__.read(); return s.disposed && s.liveSources === 0 && s.liveNodes === 0 && s.contextState === 'closed';});
    report.disposed = await page.evaluate(() => window.__HOW_PREVIOUS_AUDIO_REVIEW__.read());
    await wait(() => window.__HOW_AUDIO_REVIEW__ && window.__HOW_AUDIO_REVIEW__ !== window.__HOW_PREVIOUS_AUDIO_REVIEW__);
    report.reentryBeforeReady = await read();
    // The new owner is registered before the real entry countdown finishes.
    // App applies presentation preferences at admission, so inspect the user-
    // accessible scene after that boundary rather than accepting its defaults.
    await page.locator('.game-entry').waitFor({state:'hidden', timeout:120000});
    const reentered = await read();
    assert.equal(reentered.enabled, false); assert.equal(reentered.liveSources, 0);
    assert.equal(reentered.contextState, 'uninitialized');
    assert.equal(reentered.volume, .3, 'Volume preference survives while enabled state resets');
    report.checks.push({name:'actual-unmount-reentry-releases-sources', state:reentered});
    await page.evaluate(() => {delete window.__HOW_PREVIOUS_AUDIO_REVIEW__;});
    report.status = 'passed-automated';
    return report;
  } catch (error) {
    report.status = 'failed'; report.failure = String(error);
    report.failureOwners = await page.evaluate(() => ({
      current:window.__HOW_AUDIO_REVIEW__?.read(),
      previous:window.__HOW_PREVIOUS_AUDIO_REVIEW__?.read(),
      viewport:{width:innerWidth,height:innerHeight},
    })).catch(() => null);
    throw error;
  } finally {await save();}
}
