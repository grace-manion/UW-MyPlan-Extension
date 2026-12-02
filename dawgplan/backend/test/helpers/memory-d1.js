export class MemoryD1 {
  constructor() {
    this.professors = new Map([
      ["prof-verified-1", {
        id: "prof-verified-1",
        name: "Verified Instructor",
        normalized_name: "verified instructor",
        department: "Computer Science",
        active: 1,
        review_version: 0,
      }],
    ]);
    this.reviews = new Map();
    this.reports = new Map();
  }

  prepare(query) {
    const sql = query.replace(/\s+/g, " ").trim().toLowerCase();
    let values = [];
    const statement = {
      bind(...boundValues) {
        values = boundValues;
        return statement;
      },
      first: async () => this.first(sql, values),
      all: async () => ({ results: this.all(sql, values) }),
      run: async () => this.run(sql, values),
    };
    return statement;
  }

  async batch(statements) {
    const results = [];
    for (const statement of statements) {
      results.push(await statement.run());
    }
    return results;
  }

  first(sql, values) {
    if (sql.includes("from professors where id = ? and active = 1")) {
      const professor = this.professors.get(values[0]);
      return professor?.active === 1 ? { ...professor } : null;
    }
    if (sql.includes("from reviews r join professors p")) {
      const review = this.reviews.get(values[0]);
      const professor = review && this.professors.get(review.professor_id);
      return review && professor
        ? { ...review, review_version: professor.review_version }
        : null;
    }
    if (sql.includes("count(*) as review_count") && sql.includes("min(created_at)")) {
      const reviews = this.publicReviews(values[0]);
      return {
        review_count: reviews.length,
        first_review: reviews.map(({ created_at }) => created_at).sort()[0] ?? null,
        last_review: reviews.map(({ created_at }) => created_at).sort().at(-1) ?? null,
      };
    }
    if (sql.includes("count(*) as review_count")) {
      const reviews = this.publicReviews(values[0]);
      return {
        review_count: reviews.length,
        teaching_average: average(reviews, "teaching_rating"),
        grading_average: average(reviews, "grading_rating"),
        difficulty_average: average(reviews, "difficulty_rating"),
        hours_average: average(reviews, "hours_per_week"),
      };
    }
    return null;
  }

  all(sql, values) {
    if (sql.includes("from professors where normalized_name = ?")) {
      return [...this.professors.values()]
        .filter((professor) => professor.active === 1 && professor.normalized_name === values[0])
        .sort((left, right) => left.id.localeCompare(right.id))
        .slice(0, 2)
        .map(({ id, name, department }) => ({ id, name, department }));
    }
    if (sql.includes("from reviews r join professors p")) {
      const [status, secondStatus, limit] = values;
      return [...this.reviews.values()]
        .filter((review) => (status === "flagged" && review.flagged === 1)
          || (secondStatus === "pending" && review.status === "pending"))
        .sort((left, right) => Number(right.flagged) - Number(left.flagged))
        .slice(0, limit)
        .map((review) => ({
          ...review,
          professor_name: this.professors.get(review.professor_id)?.name,
          department: this.professors.get(review.professor_id)?.department,
          report_count: [...this.reports.values()]
            .filter((report) => report.review_id === review.id && report.status === "pending")
            .length,
        }));
    }
    if (sql.includes("from reviews")) {
      const professorId = values[0];
      let reviews = this.publicReviews(professorId)
        .sort((left, right) => right.created_at.localeCompare(left.created_at)
          || right.id.localeCompare(left.id));
      if (sql.includes("limit ? offset ?")) {
        reviews = reviews.slice(values[2], values[2] + values[1]);
      } else {
        reviews = reviews.slice(0, 20);
      }
      return reviews.map(({ id, teaching_rating, grading_rating, difficulty_rating,
        hours_per_week, comment, created_at }) => ({
        id, teaching_rating, grading_rating, difficulty_rating, hours_per_week, comment, created_at,
      }));
    }
    return [];
  }

  run(sql, values) {
    if (sql.includes("insert into reviews")) {
      const [id, professor_id, teaching_rating, grading_rating, difficulty_rating,
        hours_per_week, comment, content_screening_status] = values;
      this.reviews.set(id, {
        id, professor_id, teaching_rating, grading_rating, difficulty_rating,
        hours_per_week, comment, status: "pending", flagged: 0,
        moderation_status: "pending", content_screening_status,
        created_at: new Date().toISOString(),
      });
    } else if (sql.includes("insert into review_reports")) {
      const [id, review_id, reason] = values;
      this.reports.set(id, { id, review_id, reason, status: "pending" });
    } else if (sql.includes("update reviews set flagged = 1")) {
      const review = this.reviews.get(values[0]);
      if (review?.status === "published" && review.flagged === 0) {
        review.flagged = 1;
      }
    } else if (sql.includes("update reviews set status = ?")) {
      const [status, flagged, moderation_status, moderation_note, id] = values;
      const review = this.reviews.get(id);
      if (review) {
        Object.assign(review, {
          status, flagged, moderation_status, moderation_note,
          moderated_at: new Date().toISOString(),
        });
      }
    } else if (sql.includes("update professors set review_version = review_version + 1")) {
      const professor = this.professors.get(values[0]);
      if (professor) {
        professor.review_version += 1;
      }
    } else if (sql.includes("update review_reports set status = 'resolved'")) {
      for (const report of this.reports.values()) {
        if (report.review_id === values[0] && report.status === "pending") {
          report.status = "resolved";
        }
      }
    }
    return { success: true };
  }

  publicReviews(professorId) {
    return [...this.reviews.values()].filter((review) => review.professor_id === professorId
      && review.status === "published" && review.flagged === 0);
  }
}

function average(reviews, field) {
  return reviews.length
    ? reviews.reduce((sum, review) => sum + review[field], 0) / reviews.length
    : null;
}
