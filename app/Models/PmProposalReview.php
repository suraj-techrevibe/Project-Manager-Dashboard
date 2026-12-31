<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class PmProposalReview extends Model
{
    protected $table = 'pm_proposal_reviews';
    protected $guarded = [];

    protected $casts = ['version' => 'integer'];
}
