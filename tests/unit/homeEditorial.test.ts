import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { CALIBRATION_LAYERS, evaluateCalibrationState } from '../../src/components/home/calibrationData';
import { buildDivisionOverviewsSync, buildFeaturedHeroSignalsSync } from '../../src/services/dataService';

describe('Homepage multi-feature editorial data', () => {
  it('covers food, weather/alerts, and verified news/Ora across calibration layers in EN and BN', () => {
    assert.equal(CALIBRATION_LAYERS.length, 3);

    const [foodLayer, weatherAlertsLayer, newsOraLayer] = CALIBRATION_LAYERS;
    assert.ok(foodLayer.titleEn.toLowerCase().includes('food'));
    assert.ok(foodLayer.descEn.length > 15 && foodLayer.descBn.length > 10);

    assert.ok(weatherAlertsLayer.titleEn.toLowerCase().includes('weather'));
    assert.ok(weatherAlertsLayer.titleEn.toLowerCase().includes('alert'));
    assert.ok(weatherAlertsLayer.descEn.length > 15 && weatherAlertsLayer.descBn.length > 10);

    assert.ok(newsOraLayer.titleEn.toLowerCase().includes('news'));
    assert.ok(newsOraLayer.titleEn.toLowerCase().includes('ora'));
    assert.ok(newsOraLayer.descEn.length > 15 && newsOraLayer.descBn.length > 10);

    for (const spec of CALIBRATION_LAYERS) {
      assert.equal(evaluateCalibrationState(spec, spec.target, false), 'target');
    }
  });

  it('showcases distinct platform features across the 3 hero spatial signals instead of news-only labels', () => {
    const signals = buildFeaturedHeroSignalsSync();
    assert.equal(signals.length, 3);

    const dhaka = signals.find((s) => s.id === 'dhaka')!;
    const sylhet = signals.find((s) => s.id === 'sylhet')!;
    const chattogram = signals.find((s) => s.id === 'chattogram')!;

    assert.ok(dhaka.topicEn.toLowerCase().includes('food'));
    assert.ok(sylhet.topicEn.toLowerCase().includes('news'));
    assert.ok(chattogram.topicEn.toLowerCase().includes('rain'));
    assert.notEqual(dhaka.metricLabelEn, sylhet.metricLabelEn);
    assert.notEqual(sylhet.metricLabelEn, chattogram.metricLabelEn);
  });

  it('keeps each division alert count consistent with its top alert', () => {
    const divisions = buildDivisionOverviewsSync();
    assert.equal(divisions.length, 8);
    for (const d of divisions) {
      assert.equal(d.activePriorityCount > 0, d.topPriority !== undefined, d.division);
    }
  });
});
