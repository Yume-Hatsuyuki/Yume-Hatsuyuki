'use strict';

const { own, isText } = require('./html.cjs');

function records(data) {
  return Array.isArray(data) ? data.filter(own) : own(data) ? [data] : [];
}

function publicFields(profile) {
  return Object.assign(Object.create(null),
    ...records(profile.基础信息), ...records(profile.形态信息));
}

function heightValue(text) {
  if (!isText(text)) return undefined;
  const match = /^(\d+(?:\.\d+)?)\s*(cm|厘米|m|米)$/i.exec(text.trim());
  if (!match) return undefined;
  const value = Number(match[1]) * (/^(m|米)$/i.test(match[2]) ? 100 : 1);
  return Number.isFinite(value) && value > 0
    ? { '@type': 'QuantitativeValue', value, unitCode: 'CMT' }
    : undefined;
}

function propertyValue(key, fields, profile) {
  if (key === '生日') {
    // The original structured data publishes the month and day, not a year.
    return isText(fields.生日) ? fields.生日.match(/\d{1,2}月\d{1,2}日/)?.[0] : undefined;
  }
  if (key === '额外器官') {
    if (!isText(fields.额外器官)) return undefined;
    return fields.额外器官.split(/[,，、]/).map(part => part.trim()).filter(Boolean)
      .map(part => isText(fields[part]) ? part + '(' + fields[part] + ')' : part)
      .join(', ');
  }
  if (key === '权能' || key === '能力') {
    return records(profile[key]).map(entry => entry.名称).filter(isText).join('、');
  }
  return Object.hasOwn(fields, key) ? fields[key] : undefined;
}

function additionalProperties(keys, fields, profile) {
  return [...new Set(keys)].flatMap(key => {
    const value = propertyValue(key, fields, profile);
    return isText(value) || typeof value === 'number' || typeof value === 'boolean'
      ? [{ '@type': 'PropertyValue', name: key, value }]
      : [];
  });
}

function buildPersonSchema({ cfg, profile, name, images, contacts, avatar, origin }) {
  const settings = cfg.person || {};
  const fields = publicFields(profile);
  const url = origin + '/';
  const absolute = value => new URL(value, url).href;
  const description = isText(settings.description) ? settings.description : cfg.tagline;

  // Keep the original default avatar's stable public URL. A custom avatar
  // follows the configured image, rather than requiring another setting.
  const avatarUrl = absolute(avatar === './favicon/web-app-manifest-512x512.png'
    ? './favicon/favicon.png' : avatar);
  const gender = isText(fields.性别)
    ? (fields.性别 === '女' ? 'Female' : fields.性别 === '男' ? 'Male' : fields.性别)
    : undefined;
  const properties = additionalProperties(settings.properties || [], fields, profile);

  return {
    '@context': 'https://schema.org',
    '@type': 'ProfilePage',
    '@id': url,
    mainEntity: {
      '@type': 'Person',
      '@id': url + '#yume-hatsuyuki',
      name: name.zh,
      alternateName: [...new Set([name.en, ...(settings.alternateName || [])].filter(isText))],
      url,
      mainEntityOfPage: { '@type': 'ProfilePage', '@id': url },
      image: [...new Set(images.map(image => absolute(image.src)).concat(avatarUrl))],
      description,
      additionalType: settings.additionalType || undefined,
      gender,
      height: heightValue(fields.身高),
      knowsLanguage: settings.knowsLanguage?.length ? settings.knowsLanguage : undefined,
      knowsAbout: settings.knowsAbout?.length ? settings.knowsAbout : undefined,
      sameAs: [...new Set(contacts.filter(contact => /^https?:/i.test(contact.url)).map(contact => contact.url))],
      additionalProperty: properties.length ? properties : undefined,
    }
  };
}

module.exports = { buildPersonSchema };
