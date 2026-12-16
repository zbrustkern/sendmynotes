import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';
import type { WeddingProject } from '../lib/wedding/domain';

assert.equal(process.env.NODE_ENV, 'test');
assert.ok(process.env.SMN_TEST_DATA_DIR, 'Run with isolated SMN_TEST_DATA_DIR');

let checks = 0;
async function check(label: string, fn: () => Promise<void> | void) {
  await fn();
  checks++;
  console.log(`PASS ${label}`);
}

const ORIGIN = 'https://sendmynotes.com';

async function main() {
  const { firestoreDb, isFirestoreMock } = await import('../lib/firebase-admin');
  assert.equal(isFirestoreMock, true, 'Must use isolated mock Firestore');

  const {
    WEDDING_ARTWORK_PRESETS,
    artworkComposition,
    artworkDimensions,
    rasterMime,
    studioArtworkPresets,
    weddingArtworkPreset,
    WeddingArtworkError,
  } = await import('../lib/wedding/artwork-policy');
  const { createWeddingArtworkService } = await import('../lib/wedding/artwork');
  const {
    newWeddingHousehold,
    weddingNoteFit,
    weddingWordingIssues,
  } = await import('../lib/wedding/domain');
  const {
    LEGACY_WEDDING_FONTS,
    WEDDING_BRIDAL_FONTS,
    WEDDING_SELECTABLE_FONT_IDS,
    weddingFontDisplayName,
  } = await import('../lib/wedding/fonts');
  const { projectPatch } = await import('../lib/wedding/validation');
  const { quoteWeddingBatch } = await import('../lib/wedding-pricing');
  const {
    createWeddingProject,
    inviteWeddingMember,
    redeemWeddingInvite,
    saveWeddingHousehold,
    saveWeddingProject,
    validateCover,
    weddingState,
  } = await import('../lib/wedding/project');
  const {
    buildWeddingDeviceRecoveryEmailContent,
    sendWeddingDeviceRecoveryEmail,
    setWeddingDeviceRecoveryEmailSenderForTests,
  } = await import('../lib/wedding/email');
  const { enforceWeddingNetworkRateLimit } = await import('../lib/wedding/rate-limit');
  const {
    requireWeddingActor,
    studioCookieName,
    WEDDING_COOKIE,
    weddingInviteRef,
  } = await import('../lib/wedding/server');
  const {
    getEmailPreference,
    suppressPostPurchaseEmail,
  } = await import('../lib/post-purchase/preferences');
  const ProjectRoute = await import('../app/api/wedding/project/route');

  const postProject = (
    body: Record<string, unknown>,
    cookie = '',
    studio: 'wedding' | 'corporate' | 'kids' = 'wedding',
  ) =>
    ProjectRoute.POST(
      new Request(`${ORIGIN}/api/wedding/project`, {
        method: 'POST',
        headers: {
          host: 'sendmynotes.com',
          origin: ORIGIN,
          'content-type': 'application/json',
          'x-smn-studio': studio,
          ...(cookie ? { cookie } : {}),
        },
        body: JSON.stringify(body),
      }),
    );

  // ---------------------------------------------------------------------------
  // 1. Preset allowlist, disk assets, portrait/landscape compose, & legacy reopen
  // ---------------------------------------------------------------------------
  await check('all wedding/corporate/kids gallery presets exist in allowlist, on disk, and pass portrait & landscape compose + save/reopen', async () => {
    const weddingGallery = studioArtworkPresets('wedding');
    const weddingIds = weddingGallery.map((p) => p.id);
    for (const newPreset of [
      'preset-wedding-olive-crest',
      'preset-wedding-champagne-florals',
      'preset-wedding-botanical-arch',
    ] as const) {
      assert.ok(weddingIds.includes(newPreset), `Expected ${newPreset} in wedding gallery`);
    }

    const objects = new Map<string, Buffer>();
    const store = {
      async putOnce(key: string, bytes: Buffer) {
        objects.set(key, Buffer.from(bytes));
        return { generation: '1' };
      },
      async read(key: string) {
        const bytes = objects.get(key);
        if (!bytes) throw new WeddingArtworkError('not_found', 'Not found.', 404);
        return Buffer.from(bytes);
      },
      async remove(key: string) {
        objects.delete(key);
      },
      async removeOrphan(key: string) {
        objects.delete(key);
      },
    };
    const portraitPng = await sharp({
      create: { width: 1275, height: 1650, channels: 3, background: '#f4f1eb' },
    })
      .png()
      .toBuffer();
    const landscapePng = await sharp({
      create: { width: 1650, height: 1275, channels: 3, background: '#f4f1eb' },
    })
      .png()
      .toBuffer();
    let artworkClock = Date.now();
    const artworkService = createWeddingArtworkService({
      db: firestoreDb,
      objects: store,
      assertRuntime: () => {},
      now: () => artworkClock,
      process: async (_bytes, _mime, composition) => {
        const dims = artworkDimensions(composition.orientation);
        const master = composition.orientation === 'landscape' ? landscapePng : portraitPng;
        return {
          source: master,
          master,
          width: dims.width,
          height: dims.height,
          sourceWidth: dims.width,
          sourceHeight: dims.height,
        };
      },
    });

    for (const profile of ['wedding', 'corporate', 'kids'] as const) {
      const presets = studioArtworkPresets(profile);
      const holidayDesigns = presets.filter(item => item.id.startsWith('preset-holiday-'));
      assert.equal(holidayDesigns.length, profile === 'corporate' ? 7 : 0);
      assert.ok(presets.length >= 3, `${profile} gallery should offer presets`);
      const created = await createWeddingProject(`preset_test_${profile}_${randomUUID()}`, false, { profile });
      const cookie = `${studioCookieName(profile)}=${created.token}`;
      const actor = await requireWeddingActor(
        new Request(`${ORIGIN}/api/wedding/project`, {
          headers: { cookie, 'x-smn-studio': profile },
        }),
      );

      for (const preset of presets) {
        assert.ok(
          Object.prototype.hasOwnProperty.call(WEDDING_ARTWORK_PRESETS, preset.id),
          `${preset.id} must be in WEDDING_ARTWORK_PRESETS`,
        );
        assert.equal(weddingArtworkPreset(preset.id), preset.url);
        assert.ok(preset.url.startsWith('/presets/'), `${preset.id} must live under /presets/`);

        const diskPath = join(process.cwd(), 'public', preset.url);
        const bytes = await readFile(diskPath);
        assert.ok(bytes.length > 1000, `${preset.url} must exist as a non-empty file on disk`);
        const mime = rasterMime(bytes);
        assert.ok(['image/jpeg', 'image/png', 'image/webp'].includes(mime));

        // Portrait preset save + reopen via saveWeddingProject and weddingState.
        const before = await weddingState(actor);
        const patchedPortrait = projectPatch(before.project as WeddingProject, {
          cover: { kind: 'preset', id: preset.id },
        });
        assert.equal(patchedPortrait.cover.kind, 'preset');
        assert.equal(patchedPortrait.cover.id, preset.id);
        await saveWeddingProject(actor, {
          revision: before.project.revision,
          patch: { cover: { kind: 'preset', id: preset.id } },
        });
        const reopened = await weddingState(actor);
        assert.equal(reopened.project.cover.kind, 'preset');
        assert.equal(reopened.project.cover.id, preset.id);
        assert.equal(reopened.project.cover.url, preset.url);

        // Portrait & landscape compose validation using real disk preset bytes.
        for (const orientation of ['portrait', 'landscape'] as const) {
          artworkClock += 10_000;
          const comp = artworkComposition({
            orientation,
            fit: 'cover',
            zoom: 1,
            x: 0,
            y: 0,
            lettering: { text: '', treatment: 'classic-serif' },
          });
          assert.equal(comp.orientation, orientation);
          const composed = await artworkService.compose(created.projectId, preset.id, comp);
          assert.equal(composed.orientation, orientation);
          assert.equal(composed.sourcePresetId, preset.id);
          assert.throws(() => projectPatch(reopened.project as WeddingProject, {
            cover: {kind:'upload', id:composed.assetId, sourcePresetId:preset.id},
          }), 'The browser cannot supply preset provenance');
          assert.equal(await artworkService.validate(created.projectId, composed.assetId), true);

          const patchedComposed = projectPatch(reopened.project as WeddingProject, {
            cover: { kind: 'upload', id: composed.assetId, orientation },
          });
          assert.equal(patchedComposed.cover.kind, 'upload');
          assert.equal(patchedComposed.cover.id, composed.assetId);
          assert.equal(patchedComposed.cover.orientation, orientation);
          // Exercise the same transaction validation with the isolated object store.
          await firestoreDb.runTransaction(tx => validateCover(tx, patchedComposed));
          assert.equal(patchedComposed.cover.sourcePresetId, preset.id);
        }

        // Raw landscape preset without compose must still be rejected cleanly.
        assert.throws(
          () =>
            projectPatch(reopened.project as WeddingProject, {
              cover: { kind: 'preset', id: preset.id, orientation: 'landscape' },
            }),
          (e: any) => e.code === 'invalid_cover',
        );
      }
    }
  });

  await check('preset-bday-balloons-arch is excluded from Wedding and Group galleries yet older Wedding projects reopen cleanly', async () => {
    assert.equal(
      studioArtworkPresets('wedding').some((p) => p.id === 'preset-bday-balloons-arch'),
      false,
    );
    assert.equal(
      studioArtworkPresets('corporate').some((p) => p.id === 'preset-bday-balloons-arch'),
      false,
    );
    assert.equal(
      studioArtworkPresets('kids').some((p) => p.id === 'preset-bday-balloons-arch'),
      true,
    );
    assert.equal(
      weddingArtworkPreset('preset-bday-balloons-arch'),
      '/presets/birthday-balloons.jpg',
    );

    const created = await createWeddingProject(`legacy_bday_${randomUUID()}`, false, {
      profile: 'wedding',
    });
    const actor = await requireWeddingActor(
      new Request(`${ORIGIN}/api/wedding/project`, {
        headers: { cookie: `${WEDDING_COOKIE}=${created.token}` },
      }),
    );
    const initial = await weddingState(actor);
    await saveWeddingProject(actor, {
      revision: initial.project.revision,
      patch: { cover: { kind: 'preset', id: 'preset-bday-balloons-arch' } },
    });
    const reopened = await weddingState(actor);
    assert.equal(reopened.project.cover.kind, 'preset');
    assert.equal(reopened.project.cover.id, 'preset-bday-balloons-arch');
    assert.equal(reopened.project.cover.url, '/presets/birthday-balloons.jpg');
  });

  // ---------------------------------------------------------------------------
  // 2. Customer-facing font display names on overflow errors
  // ---------------------------------------------------------------------------
  await check('overflow errors from weddingNoteFit and weddingWordingIssues display studio font names, never Handwrytten labels', async () => {
    const created = await createWeddingProject(`font_labels_${randomUUID()}`, false, {
      profile: 'wedding',
    });
    const actor = await requireWeddingActor(
      new Request(`${ORIGIN}/api/wedding/project`, {
        headers: { cookie: `${WEDDING_COOKIE}=${created.token}` },
      }),
    );
    const snapshot = await weddingState(actor);
    const baseProject = snapshot.project as WeddingProject;
    const row = newWeddingHousehold('wh_overflow_check');
    row.envelopeName = 'Jordan & Taylor';
    row.firstName = 'Jordan';
    row.lastName = 'Taylor';
    row.insideName = 'Jordan & Taylor';
    row.identityConfirmed = true;
    row.insideNameConfirmed = true;
    // 14 short paragraphs force a line-count overflow well under 450 characters.
    const overflowingBody = Array.from({ length: 14 }, (_, i) => `Line ${i + 1} thank you!`).join('\n');

    const supplierLabelsById = new Map<string, string>([
      ...WEDDING_BRIDAL_FONTS.map((f) => [f.id, f.handwryttenLabel] as const),
      ...Object.values(LEGACY_WEDDING_FONTS).map((f) => [f.id, f.handwryttenLabel] as const),
    ]);

    for (const fontId of WEDDING_SELECTABLE_FONT_IDS) {
      const displayName = weddingFontDisplayName(fontId);
      const supplierLabel = supplierLabelsById.get(fontId);
      assert.ok(supplierLabel, `Missing supplier label for ${fontId}`);

      const project: WeddingProject = {
        ...baseProject,
        handwriting: fontId,
        sharedBody: overflowingBody,
        signOff: 'With love,\nAlex & Jamie',
      };
      const fit = weddingNoteFit(project, row);
      assert.equal(fit.fits, false, `Expected ${fontId} note to overflow`);
      assert.ok(fit.issues.length > 0);
      const fitText = fit.issues.join(' ');
      assert.ok(
        fitText.includes(displayName),
        `Expected weddingNoteFit issues for ${fontId} to include "${displayName}", got: ${fitText}`,
      );
      assert.ok(
        !fitText.includes(supplierLabel),
        `weddingNoteFit issues for ${fontId} must never leak "${supplierLabel}", got: ${fitText}`,
      );

      const issues = weddingWordingIssues(project, row);
      const issuesText = issues.join(' ');
      assert.ok(
        issuesText.includes(displayName),
        `Expected weddingWordingIssues for ${fontId} to include "${displayName}", got: ${issuesText}`,
      );
      assert.ok(
        !issuesText.includes(supplierLabel),
        `weddingWordingIssues for ${fontId} must never leak "${supplierLabel}", got: ${issuesText}`,
      );
      assert.ok(!issuesText.includes('Ambitious Anita'));
    }

    // Explicit assertion for default wedding font hwAnita -> Heirloom Script.
    assert.equal(weddingFontDisplayName('hwAnita'), 'Heirloom Script');
  });

  // ---------------------------------------------------------------------------
  // 3. Split-batch 1 + 99 quote verification
  // ---------------------------------------------------------------------------
  await check('split-batch 1 + 99 quotes match $9.00 + $703.00 = $712.00 vs single-checkout 100 = $710.00', () => {
    const firstCard = quoteWeddingBatch(1, 0);
    assert.equal(firstCard.unitCents, 900);
    assert.equal(firstCard.subtotalCents, 900);

    const remaining99 = quoteWeddingBatch(99, 1);
    assert.equal(remaining99.unitCents, 710);
    assert.equal(remaining99.subtotalCents, 70300);
    assert.equal(firstCard.subtotalCents + remaining99.subtotalCents, 71200);

    const all100 = quoteWeddingBatch(100, 0);
    assert.equal(all100.unitCents, 710);
    assert.equal(all100.subtotalCents, 71000);
  });

  // ---------------------------------------------------------------------------
  // 4. Device recovery & email handoff safety
  // ---------------------------------------------------------------------------
  await check('flushed owner edits (cover, return address, shared body) appear when device link is redeemed in a fresh browser', async () => {
    const created = await createWeddingProject(`handoff_owner_${randomUUID()}`, false, {
      profile: 'wedding',
    });
    const ownerCookie = `${WEDDING_COOKIE}=${created.token}`;
    const owner = await requireWeddingActor(
      new Request(`${ORIGIN}/api/wedding/project`, { headers: { cookie: ownerCookie } }),
    );
    const before = await weddingState(owner);

    await saveWeddingProject(owner, {
      revision: before.project.revision,
      patch: {
        cover: { kind: 'preset', id: 'preset-wedding-olive-crest' },
        sharedBody: 'Thank you so much for celebrating our wedding weekend with us!',
        returnAddress: {
          firstName: 'Alex & Jamie',
          lastName: 'Rivera',
          address1: '742 Evergreen Terrace',
          address2: 'Apt 4B',
          city: 'Chicago',
          state: 'IL',
          zip: '60611',
          country: 'US',
        },
      },
    });

    const invite = await inviteWeddingMember(owner, { kind: 'device' });
    const token = invite.link.split('#wedding=')[1];
    assert.ok(token && /^[a-f0-9]{64}$/.test(token));

    // Fresh browser session (no cookies) redeems the link.
    const redeemRes = await postProject({ action: 'redeem', token });
    assert.equal(redeemRes.status, 200);
    const redeemed = await redeemRes.json();
    assert.equal(redeemed.actor.role, 'owner');
    assert.equal(redeemed.actor.actorId, owner.actorId);
    assert.equal(redeemed.project.cover.id, 'preset-wedding-olive-crest');
    assert.equal(
      redeemed.project.sharedBody,
      'Thank you so much for celebrating our wedding weekend with us!',
    );
    assert.equal(redeemed.project.returnAddress.firstName, 'Alex & Jamie');
    assert.equal(redeemed.project.returnAddress.city, 'Chicago');
  });

  await check('editor (partner) is rejected with 403 for both device invite and emailDeviceLink', async () => {
    const created = await createWeddingProject(`editor_guard_${randomUUID()}`, false, {
      profile: 'wedding',
    });
    const ownerCookie = `${WEDDING_COOKIE}=${created.token}`;
    const owner = await requireWeddingActor(
      new Request(`${ORIGIN}/api/wedding/project`, { headers: { cookie: ownerCookie } }),
    );
    const partnerInvite = await inviteWeddingMember(owner, { kind: 'partner' });
    const partnerRedeem = await redeemWeddingInvite(partnerInvite.link.split('#wedding=')[1]);
    const editorCookie = `${WEDDING_COOKIE}=${partnerRedeem.token}`;
    const editor = await requireWeddingActor(
      new Request(`${ORIGIN}/api/wedding/project`, { headers: { cookie: editorCookie } }),
    );
    assert.equal(editor.role, 'editor');

    await assert.rejects(
      () => inviteWeddingMember(editor, { kind: 'device' }),
      (e: any) => e.status === 403 && e.code === 'owner_required',
    );

    let emailCalls = 0;
    setWeddingDeviceRecoveryEmailSenderForTests(async () => {
      emailCalls++;
      return { data: { id: 'should_not_send' } };
    });
    try {
      const res = await postProject(
        { action: 'emailDeviceLink', email: 'partner@example.com', confirmed: true },
        editorCookie,
      );
      assert.equal(res.status, 403);
      const data = await res.json();
      assert.equal(data.code, 'owner_required');
      assert.equal(emailCalls, 0);
    } finally {
      setWeddingDeviceRecoveryEmailSenderForTests(null);
    }
  });

  await check('missing confirmed:true or invalid email on emailDeviceLink rejects cleanly before issuing/revoking any invite', async () => {
    const created = await createWeddingProject(`confirm_guard_${randomUUID()}`, false, {
      profile: 'wedding',
    });
    const ownerCookie = `${WEDDING_COOKIE}=${created.token}`;
    const owner = await requireWeddingActor(
      new Request(`${ORIGIN}/api/wedding/project`, { headers: { cookie: ownerCookie } }),
    );
    const existingInvite = await inviteWeddingMember(owner, { kind: 'device' });

    const missingConfirm = await postProject(
      { action: 'emailDeviceLink', email: 'owner@example.com' },
      ownerCookie,
    );
    assert.equal(missingConfirm.status, 400);
    assert.equal((await missingConfirm.json()).code, 'email_confirmation_required');

    const falseConfirm = await postProject(
      { action: 'emailDeviceLink', email: 'owner@example.com', confirmed: false },
      ownerCookie,
    );
    assert.equal(falseConfirm.status, 400);
    assert.equal((await falseConfirm.json()).code, 'email_confirmation_required');

    const invalidEmail = await postProject(
      { action: 'emailDeviceLink', email: 'not-an-email', confirmed: true },
      ownerCookie,
    );
    assert.equal(invalidEmail.status, 400);
    assert.equal((await invalidEmail.json()).code, 'invalid_email');

    // Prior unused recovery invite must remain intact and unrevoked!
    const inviteSnap = (await weddingInviteRef(existingInvite.inviteId).get()).data();
    assert.ok(inviteSnap);
    assert.equal(inviteSnap.revoked, false);
    assert.equal(inviteSnap.consumedAt, null);
  });

  await check('simulated Resend failure still returns 200 with live usable recovery link so owner is never stranded', async () => {
    const created = await createWeddingProject(`resend_fail_${randomUUID()}`, false, {
      profile: 'wedding',
    });
    const ownerCookie = `${WEDDING_COOKIE}=${created.token}`;
    const owner = await requireWeddingActor(
      new Request(`${ORIGIN}/api/wedding/project`, { headers: { cookie: ownerCookie } }),
    );

    // 1) Direct helper test with throwing Resend client.
    const directFailure = await sendWeddingDeviceRecoveryEmail(
      {
        to: 'bride@example.com',
        studioLabel: 'Wedding thank-yous',
        recoveryUrl: `${ORIGIN}/thank-you/wedding#wedding=${'a'.repeat(64)}`,
        projectId: owner.projectId,
        inviteId: 'inv_direct_throw',
      },
      {
        sendEmail: async () => {
          throw new Error('simulated_resend_500_with_secret_token');
        },
      },
    );
    assert.equal(directFailure.sent, false);
    assert.equal(directFailure.error, 'recovery_email_send_failed');
    assert.ok(!JSON.stringify(directFailure).includes('a'.repeat(64)));

    // 2) End-to-end route test with throwing Resend client.
    setWeddingDeviceRecoveryEmailSenderForTests(async () => {
      throw new Error('simulated_resend_outage');
    });
    try {
      const res = await postProject(
        { action: 'emailDeviceLink', email: 'bride@example.com', confirmed: true },
        ownerCookie,
      );
      assert.equal(res.status, 200);
      const data = await res.json();
      assert.equal(data.emailSent, false);
      assert.equal(typeof data.emailWarning, 'string');
      assert.ok(data.emailWarning.length > 0);
      assert.equal(typeof data.link, 'string');
      assert.ok(data.link.includes('#wedding='));
      assert.equal(typeof data.inviteId, 'string');

      // Returned live link must redeem cleanly into an owner session!
      const token = data.link.split('#wedding=')[1];
      const redeemRes = await postProject({ action: 'redeem', token });
      assert.equal(redeemRes.status, 200);
      const redeemed = await redeemRes.json();
      assert.equal(redeemed.actor.role, 'owner');
      assert.equal(redeemed.actor.actorId, owner.actorId);
    } finally {
      setWeddingDeviceRecoveryEmailSenderForTests(null);
    }
  });

  await check('successful emailDeviceLink sends strictly transactional fragment-only email with zero guest PII and zero opt-in writes', async () => {
    const prevHmac = process.env.POST_PURCHASE_SENDER_HMAC_KEY;
    process.env.POST_PURCHASE_SENDER_HMAC_KEY = 'sprint-0038-test-hmac-secret-32-chars-min';
    try {
      const created = await createWeddingProject(`resend_ok_${randomUUID()}`, false, {
        profile: 'wedding',
      });
      const ownerCookie = `${WEDDING_COOKIE}=${created.token}`;
      const owner = await requireWeddingActor(
        new Request(`${ORIGIN}/api/wedding/project`, { headers: { cookie: ownerCookie } }),
      );
      // Add a guest with sensitive PII to prove none of it ever enters the recovery email.
      await saveWeddingHousehold(owner, {
        patch: {
          envelopeName: 'Aunt Beatrice Confidential',
          firstName: 'Beatrice',
          lastName: 'Confidential',
          insideName: 'Aunt Beatrice',
          gift: 'Secret Heirloom Espresso Machine',
          address: {
            address1: '999 Private Street',
            address2: '',
            city: 'Madison',
            state: 'WI',
            zip: '53703',
            country: 'US',
          },
          addressConfirmed: true,
        },
      });

      const captured: Array<{
        payload: { from: string; to: string[]; subject: string; text: string; html: string };
        idempotencyKey: string;
      }> = [];
      setWeddingDeviceRecoveryEmailSenderForTests(async (payload, options) => {
        captured.push({ payload, idempotencyKey: options.idempotencyKey });
        return { data: { id: 're_sprint_0038_ok' } };
      });

      const targetEmail = '  Bride+Handoff@Example.com  ';
      const normalized = 'bride+handoff@example.com';
      const res = await postProject(
        { action: 'emailDeviceLink', email: targetEmail, confirmed: true },
        ownerCookie,
      );
      assert.equal(res.status, 200);
      const data = await res.json();
      assert.equal(data.emailSent, true);
      assert.equal(data.sentTo, normalized);
      assert.ok(typeof data.link === 'string' && data.link.includes('#wedding='));
      assert.equal(captured.length, 1);

      const sent = captured[0];
      assert.deepEqual(sent.payload.to, [normalized]);
      assert.equal(
        sent.idempotencyKey,
        `wedding-device-recovery:${owner.projectId}:${data.inviteId}`,
      );
      const fullUrl = `${ORIGIN}${data.link}`;
      assert.ok(sent.payload.text.includes(fullUrl));
      assert.ok(sent.payload.html.includes(fullUrl));
      assert.match(sent.payload.text, /7 days/i);
      assert.match(sent.payload.text, /once/i);
      assert.doesNotMatch(
        sent.payload.subject + sent.payload.text + sent.payload.html,
        /Beatrice|Confidential|Espresso|999 Private Street|Madison/i,
      );
      // Strictly transactional: never manufactures any email_preferences opt-in consent.
      assert.equal(await getEmailPreference(normalized), null);

      // Content builder rejects non-fragment URLs cleanly.
      assert.throws(
        () => buildWeddingDeviceRecoveryEmailContent('Wedding thank-yous', `${ORIGIN}/thank-you/wedding?token=leak`),
        (e: any) => e.code === 'invalid_recovery_url' && e.status === 400,
      );
    } finally {
      setWeddingDeviceRecoveryEmailSenderForTests(null);
      if (prevHmac === undefined) delete process.env.POST_PURCHASE_SENDER_HMAC_KEY;
      else process.env.POST_PURCHASE_SENDER_HMAC_KEY = prevHmac;
    }
  });

  await check('suppressed email in email_preferences does NOT call Resend, reports suppressed:true, and route still returns live link', async () => {
    const prevHmac = process.env.POST_PURCHASE_SENDER_HMAC_KEY;
    process.env.POST_PURCHASE_SENDER_HMAC_KEY = 'sprint-0038-test-hmac-secret-32-chars-min';
    try {
      for (const state of ['unsubscribed', 'bounced', 'complained'] as const) {
        const email = `suppressed-${state}@example.com`;
        await suppressPostPurchaseEmail(email, state);

        let directCalls = 0;
        const result = await sendWeddingDeviceRecoveryEmail(
          {
            to: email.toUpperCase(),
            studioLabel: 'Wedding thank-yous',
            recoveryUrl: `${ORIGIN}/thank-you/wedding#wedding=${'b'.repeat(64)}`,
            projectId: 'wp_suppressed_direct',
            inviteId: `inv_${state}`,
          },
          {
            sendEmail: async () => {
              directCalls++;
              return { data: { id: 'must_never_send' } };
            },
          },
        );
        assert.equal(directCalls, 0, `Resend must not be called for ${state} address`);
        assert.equal(result.sent, false);
        assert.equal(result.suppressed, true);
        assert.equal(
          result.reason,
          'This email address has opted out of emails. Copy your private link below instead.',
        );
      }

      // Route-level check: suppressed address never calls Resend AND still returns 200 with live link.
      const created = await createWeddingProject(`suppressed_route_${randomUUID()}`, false, {
        profile: 'wedding',
      });
      const ownerCookie = `${WEDDING_COOKIE}=${created.token}`;
      let routeCalls = 0;
      setWeddingDeviceRecoveryEmailSenderForTests(async () => {
        routeCalls++;
        return { data: { id: 'must_never_send' } };
      });
      const res = await postProject(
        { action: 'emailDeviceLink', email: 'suppressed-unsubscribed@example.com', confirmed: true },
        ownerCookie,
      );
      assert.equal(res.status, 200);
      const data = await res.json();
      assert.equal(routeCalls, 0);
      assert.equal(data.emailSent, false);
      assert.equal(
        data.emailWarning,
        'This email address has opted out of emails. Copy your private link below instead.',
      );
      assert.ok(typeof data.link === 'string' && data.link.includes('#wedding='));
    } finally {
      setWeddingDeviceRecoveryEmailSenderForTests(null);
      if (prevHmac === undefined) delete process.env.POST_PURCHASE_SENDER_HMAC_KEY;
      else process.env.POST_PURCHASE_SENDER_HMAC_KEY = prevHmac;
    }
  });

  await check('recovery_email network rate limit (5/15min) and per-project daily cap (5/day) enforce bounded usage and fail closed', async () => {
    const secret = 'sprint-0038-network-rate-limit-secret-24plus';
    try {
      process.env.PROMOTION_NETWORK_SOURCE = 'firebase-app-hosting';
      process.env.PROMOTION_NETWORK_HASH_SECRET = secret;
      const now = 1_795_000_000_000;
      const req = new Request(`${ORIGIN}/api/wedding/project`, {
        headers: { 'x-fah-client-ip': '198.51.100.42' },
      });
      for (let i = 0; i < 5; i++) {
        await enforceWeddingNetworkRateLimit(req, 'recovery_email', now);
      }
      await assert.rejects(
        () => enforceWeddingNetworkRateLimit(req, 'recovery_email', now),
        (e: any) => e.code === 'rate_limited' && e.status === 429,
      );
      // Resets cleanly in next 15-minute window.
      await enforceWeddingNetworkRateLimit(req, 'recovery_email', now + 15 * 60_000);

      // Fails closed if edge client IP is missing.
      await assert.rejects(
        () => enforceWeddingNetworkRateLimit(new Request(`${ORIGIN}/api/wedding/project`), 'recovery_email', now),
        (e: any) => e.code === 'network_validation_unavailable' && e.status === 503,
      );
    } finally {
      delete process.env.PROMOTION_NETWORK_SOURCE;
      delete process.env.PROMOTION_NETWORK_HASH_SECRET;
    }

    // Per-project daily cap (5 recovery emails / project / 24h) enforced cleanly before 6th invite.
    const created = await createWeddingProject(`cap_project_${randomUUID()}`, false, {
      profile: 'wedding',
    });
    const ownerCookie = `${WEDDING_COOKIE}=${created.token}`;
    setWeddingDeviceRecoveryEmailSenderForTests(async () => ({ data: { id: 're_cap_ok' } }));
    try {
      let fifthInviteId = '';
      for (let i = 1; i <= 5; i++) {
        const res = await postProject(
          { action: 'emailDeviceLink', email: `owner${i}@example.com`, confirmed: true },
          ownerCookie,
        );
        assert.equal(res.status, 200);
        const data = await res.json();
        assert.equal(data.emailSent, true);
        fifthInviteId = data.inviteId;
      }
      const sixth = await postProject(
        { action: 'emailDeviceLink', email: 'owner6@example.com', confirmed: true },
        ownerCookie,
      );
      assert.equal(sixth.status, 429);
      assert.equal((await sixth.json()).code, 'recovery_email_limit');
      // 5th invite remains unrevoked!
      assert.equal((await weddingInviteRef(fifthInviteId).get()).data()?.revoked, false);
    } finally {
      setWeddingDeviceRecoveryEmailSenderForTests(null);
    }
  });

  console.log(`Passed ${checks} Sprint 0038 wedding checks.`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
