<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class PmActionItemEvent extends Model
{
    protected $fillable = ['pm_action_item_id', 'user_id', 'type', 'body', 'follow_up_date'];

    protected $casts = ['follow_up_date' => 'date:Y-m-d'];
}
