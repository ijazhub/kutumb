const memberService = require('../services/member.service');

/** GET /api/members — family tree and the upload screen's member picker */
async function list(req, res, next) {
  try {
    res.json({ members: await memberService.listMembers() });
  } catch (err) {
    next(err);
  }
}

/** POST /api/members — the "Add a family member" modal */
async function create(req, res, next) {
  try {
    const { name, relation, dob, bloodGroup, allergies, avatarColor } = req.body || {};

    if (!name || !String(name).trim()) {
      return res.status(400).json({
        error: 'name_required',
        message: 'Enter the person\u2019s name.',
      });
    }

    const member = await memberService.createMember({
      name: String(name).trim(), relation, dob, bloodGroup, allergies, avatarColor,
    });
    res.status(201).json({ member });
  } catch (err) {
    next(err);
  }
}

/** GET /api/members/:id/profile — the profile slide-out panel */
async function profile(req, res, next) {
  try {
    res.json({ profile: await memberService.getProfile(req.params.id) });
  } catch (err) {
    next(err);
  }
}

/** GET /api/members/:id/dashboard — stat cards, tab cards, timeline */
async function dashboard(req, res, next) {
  try {
    res.json({ dashboard: await memberService.getDashboard(req.params.id) });
  } catch (err) {
    next(err);
  }
}

module.exports = { list, create, profile, dashboard };
